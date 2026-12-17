import "server-only";
import { randomUUID } from "node:crypto";
import { isIP } from "node:net";
import { z, ZodError } from "zod";
import { AppError, idSchema, MAX_BODY_BYTES, requireAdmin, type Actor } from "../domain/model";
import { adminApp, adminAuth, adminDb } from "./firebase-admin";
import { WorkspaceService } from "./service";

const joinSchema = z.strictObject({ code: z.string().max(100).optional() });
const rotateSchema = z.strictObject({ generation: z.number().int().positive() });

const invalidCredentials = new Set([
  "auth/argument-error",
  "auth/invalid-id-token",
  "auth/id-token-expired",
  "auth/id-token-revoked",
  "auth/user-disabled",
  "auth/user-not-found",
]);

export async function identity(request: Request): Promise<Actor> {
  const authorization = request.headers.get("authorization");
  if (!authorization || authorization.length > 10000 || !/^Bearer [^\s,]+$/.test(authorization))
    throw new AppError(401, "認証が必要です。");
  const auth = adminAuth();
  try {
    const token = await auth.verifyIdToken(authorization.slice(7), true);
    if (token.admin !== true || token.firebase?.sign_in_provider !== "password")
      return { uid: token.uid, admin: false };
    // A valid token can predate a change to the current role or provider.
    const current = await auth.getUser(token.uid);
    const admin =
      !current.disabled &&
      current.customClaims?.admin === true &&
      current.providerData.some((provider) => provider.providerId === "password");
    return { uid: token.uid, admin };
  } catch (error) {
    // A transient provider failure must fail closed without logging out the
    // administrator and destroying unsaved work as though the token expired.
    if (
      error &&
      typeof error === "object" &&
      "code" in error &&
      typeof error.code === "string" &&
      invalidCredentials.has(error.code)
    )
      throw new AppError(401, "認証が無効です。再度ログインしてください。");
    throw error;
  }
}

export function checkOrigin(request: Request) {
  const site = request.headers.get("sec-fetch-site");
  const origin = request.headers.get("origin");
  const url = new URL(request.url);
  // Next normalizes a loopback URL to localhost in development. Still
  // compare against the exact browser host and port, never a forwarded host.
  const host = request.headers.get("host");
  if (url.hostname === "localhost" && host === "127.0.0.1" + (url.port ? ":" + url.port : ""))
    url.hostname = "127.0.0.1";
  if (
    (site && site !== "same-origin" && site !== "none") ||
    (origin !== null && origin !== url.origin)
  )
    throw new AppError(403, "許可されていない送信元です。");
}

export function clientAddress(headers: Headers, vercel = process.env.VERCEL === "1") {
  // Only Vercel's platform-controlled header is authoritative. A client-
  // supplied X-Forwarded-For must never create a new counter.
  const ip = vercel ? headers.get("x-vercel-forwarded-for")?.trim() : null;
  if (!ip || !isIP(ip)) return "shared";
  return isIP(ip) === 6 ? new URL("http://[" + ip + "]").hostname : ip;
}

async function readBytes(request: Request, maximum: number) {
  const length = request.headers.get("content-length");
  if (length !== null && !/^\d+$/.test(length))
    throw new AppError(400, "送信サイズが正しくありません。");
  if (request.headers.has("content-encoding"))
    throw new AppError(415, "圧縮されたデータは送信できません。");
  if (Number(length) > maximum) throw new AppError(413, "送信内容が大きすぎます。");
  if (!request.body) return new Uint8Array();
  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  try {
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > maximum) {
        await reader.cancel();
        throw new AppError(413, "送信内容が大きすぎます。");
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }
  if (length !== null && Number(length) !== size)
    throw new AppError(400, "送信サイズが正しくありません。");
  return Buffer.concat(chunks, size);
}

export async function readBody(request: Request, maximum = MAX_BODY_BYTES): Promise<unknown> {
  const contentType = request.headers.get("content-type") ?? "";
  if (!/^application\/json(?:\s*;\s*charset\s*=\s*(?:utf-8|"utf-8"))?$/i.test(contentType))
    throw new AppError(415, "JSON形式で送信してください。");
  const bytes = await readBytes(request, maximum);
  if (!bytes.length) throw new AppError(400, "入力内容がありません。");
  try {
    return JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes));
  } catch {
    throw new AppError(400, "JSON形式が正しくありません。");
  }
}

const routes = new Set([
  "GET admin",
  "POST join",
  "GET results/:id",
  "POST submit/:id",
  "GET catalogs",
  "POST catalogs",
  "GET catalogs/:id",
  "PUT catalogs/:id",
  "DELETE catalogs/:id",
  "GET sessions",
  "POST sessions",
  "DELETE sessions/:id",
  "GET sessions/:id/teams",
  "GET sessions/:id/codes",
  "POST sessions/:id/rotate",
  "POST sessions/:id/open",
  "POST sessions/:id/closed",
  "POST sessions/:id/publish",
]);

async function dispatch(request: Request, segments: string[]) {
  checkOrigin(request);
  const [resource, id, operation] = segments;
  const route =
    request.method + " " + segments.map((part, i) => (i === 1 ? ":id" : part)).join("/");
  if (segments.some((part) => !part || part.includes("/")) || !routes.has(route))
    throw new AppError(404, "見つかりません。");
  if (id) idSchema.parse(id);
  const actor = await identity(request);
  if (!["join", "results", "submit"].includes(resource)) requireAdmin(actor);
  const projectId = adminApp().options.projectId;
  if (!projectId) throw new Error("Missing project ID");
  const service = new WorkspaceService(adminDb(), projectId);
  await service.rateLimit(
    resource + ":" + actor.uid,
    resource === "join" ? 20 : resource === "submit" ? 40 : 180,
  );
  const cursor = new URL(request.url).searchParams.get("cursor") ?? undefined;

  switch (route) {
    case "GET admin":
      return { admin: true };
    case "POST join": {
      const { code } = joinSchema.parse(await readBody(request, 512));
      const channel = code === undefined ? "public" : "code";
      await service.rateLimit(
        "join-ip:" + channel + ":" + clientAddress(request.headers),
        120,
        600_000,
      );
      return service.join(actor, code);
    }
    case "GET results/:id":
      return service.results(actor, id);
    case "POST submit/:id":
      return service.submit(actor, id, await readBody(request, 4096));
    case "GET catalogs":
      return service.listCatalogs(actor, cursor);
    case "GET catalogs/:id":
      return service.getCatalog(actor, id);
    case "POST catalogs":
    case "PUT catalogs/:id":
      return service.saveCatalog(actor, await readBody(request), id);
    case "DELETE catalogs/:id":
      await readBytes(request, 0);
      await service.deleteCatalog(actor, id);
      return { deleted: true };
    case "GET sessions":
      return service.listSessions(actor, cursor);
    case "POST sessions":
      return service.createSession(actor, await readBody(request, 4096));
    case "GET sessions/:id/teams":
      return service.listTeams(actor, id);
    case "GET sessions/:id/codes":
      return service.invitations(actor, id);
    case "POST sessions/:id/rotate": {
      const { generation } = rotateSchema.parse(await readBody(request, 128));
      await service.rotateCodes(actor, id, generation);
      return { updated: true };
    }
    case "POST sessions/:id/open":
    case "POST sessions/:id/closed":
      await readBytes(request, 0);
      await service.setStatus(actor, id, operation === "open" ? "open" : "closed");
      return { updated: true };
    case "POST sessions/:id/publish":
      await readBytes(request, 0);
      await service.activatePublic(actor, id);
      return { updated: true };
    case "DELETE sessions/:id":
      await readBytes(request, 0);
      await service.deleteSession(actor, id);
      return { deleted: true };
    default:
      throw new AppError(404, "見つかりません。");
  }
}

export async function handle(request: Request, segments: string[]) {
  const requestId = randomUUID();
  const headers = new Headers({
    "Cache-Control": "private, no-store",
    "X-Request-ID": requestId,
    "X-Content-Type-Options": "nosniff",
  });
  try {
    return Response.json(await dispatch(request, segments), { headers });
  } catch (error) {
    const status = error instanceof AppError ? error.status : error instanceof ZodError ? 400 : 503;
    const message =
      error instanceof AppError
        ? error.message
        : status === 400
          ? "入力内容を確認してください。"
          : "サービスに接続できません。しばらくしてから再試行してください。";
    if (status >= 500)
      console.error(
        JSON.stringify({
          requestId,
          event: "workspace_api_failed",
          errorType: error instanceof Error ? error.name : "unknown",
        }),
      );
    if (error instanceof AppError && error.retryAfter)
      headers.set("Retry-After", String(error.retryAfter));
    if (status === 401) headers.set("WWW-Authenticate", "Bearer");
    return Response.json({ error: message, requestId }, { status, headers });
  }
}
