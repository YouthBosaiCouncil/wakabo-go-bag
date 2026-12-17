import { generateKeyPairSync } from "node:crypto";
import { describe, expect, it } from "vitest";
import {
  assertLocal,
  checkDeployment,
  firebaseConfig,
  parseAccount,
  validCronSecret,
  workspaceReady,
} from "../src/server/config.ts";
import { checkOrigin, clientAddress, readBody } from "../src/server/http";
import { csvCell, csvFilename } from "../src/domain/csv";
import { catalogInputSchema, idSchema, normalizeCode, validCode } from "../src/domain/model";

const local = {
  FIREBASE_PROJECT_ID: "demo-wakabo",
  NEXT_PUBLIC_FIREBASE_PROJECT_ID: "demo-wakabo",
  FIRESTORE_EMULATOR_HOST: "127.0.0.1:8180",
  FIREBASE_AUTH_EMULATOR_HOST: "127.0.0.1:9099",
};

describe("deployment boundaries", () => {
  it("requires a matching pair of loopback emulators with an isolated project and no credentials", () => {
    expect(firebaseConfig(local).emulated).toBe(true);
    for (const override of [
      { FIREBASE_PROJECT_ID: "other-app" },
      { NEXT_PUBLIC_FIREBASE_PROJECT_ID: "other-app" },
      { FIRESTORE_EMULATOR_HOST: "" },
      { FIREBASE_AUTH_EMULATOR_HOST: "" },
      { FIREBASE_AUTH_EMULATOR_HOST: "example.test:9099" },
      { FIRESTORE_EMULATOR_HOST: "localhost:8180" },
      { VERCEL: "1" },
      { VERCEL_ENV: "preview" },
      { FIREBASE_SERVICE_ACCOUNT_JSON: "{}" },
      { GOOGLE_APPLICATION_CREDENTIALS: "key.json" },
    ])
      expect(() => assertLocal({ ...local, ...override })).toThrow();
    expect(() =>
      firebaseConfig({ ...local, NODE_ENV: "production", ALLOW_LOCAL_EMULATORS: "true" }),
    ).toThrow();
    const explicit = {
      ...local,
      NODE_ENV: "production",
      ALLOW_LOCAL_EMULATORS: "true",
      NEXT_PUBLIC_USE_EMULATORS: "true",
    };
    expect(firebaseConfig(explicit).emulated).toBe(true);
    expect(() => firebaseConfig({ ...explicit, VERCEL: "1" })).toThrow();
  });
  it("isolates partial settings, implicit cloud credentials and mismatches between build and runtime", () => {
    const web = {
      NEXT_PUBLIC_FIREBASE_API_KEY: "demo-key",
      NEXT_PUBLIC_FIREBASE_APP_ID: "demo-app",
      NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN: "sample-project.firebaseapp.com",
      NEXT_PUBLIC_FIREBASE_PROJECT_ID: "sample-project",
    };
    const host = { ...web, FIREBASE_PROJECT_ID: "sample-project" };
    const explicit = { ...host, GOOGLE_APPLICATION_CREDENTIALS: "/trusted/key.json" };
    expect(() => firebaseConfig(host)).toThrow();
    expect(() => firebaseConfig({ ...explicit, GOOGLE_APPLICATION_CREDENTIALS: " " })).toThrow();
    expect(() => firebaseConfig({ ...explicit, NODE_TLS_REJECT_UNAUTHORIZED: "0" })).toThrow();
    expect(workspaceReady(explicit, web)).toBe(true);
    expect(workspaceReady(host, web)).toBe(false);
    expect(workspaceReady({ ...explicit, VERCEL: "1" }, web)).toBe(false);
    for (const key of Object.keys(web)) {
      expect(workspaceReady(explicit, { ...web, [key]: "" })).toBe(false);
      expect(workspaceReady(explicit, { ...web, [key]: "mismatched" })).toBe(false);
    }
    const demo = { ...web, ...local, NEXT_PUBLIC_USE_EMULATORS: "true" };
    expect(workspaceReady(demo, demo)).toBe(true);
    expect(workspaceReady(demo, { ...demo, NEXT_PUBLIC_USE_EMULATORS: "false" })).toBe(false);
    expect(workspaceReady({ ...demo, FIRESTORE_EMULATOR_HOST: "" }, demo)).toBe(false);
    expect(workspaceReady(explicit, { ...web, NEXT_PUBLIC_USE_EMULATORS: "true" })).toBe(false);
  });
  it("also rejects sensitive public settings outside the deployment platform", () => {
    const secret = crypto.randomUUID();
    for (const extra of [
      { NEXT_PUBLIC_ACCESS_TOKEN: "internal" },
      { NEXT_PUBLIC_CLIENT_SECRET: "internal" },
      { NEXT_PUBLIC_APP_DESCRIPTION: "Part of a string " + secret },
      { NEXT_PUBLIC_OTHER: "-----BEGIN PRIVATE KEY-----" },
    ]) {
      expect(() => checkDeployment({ CRON_SECRET: secret, ...extra })).toThrow(
        /^A private setting must not be exposed through NEXT_PUBLIC_\*\.$/,
      );
    }
    expect(() => checkDeployment({ NEXT_PUBLIC_FIREBASE_API_KEY: "demo-key" })).not.toThrow();
  });
  it("requires production credentials, matching projects, Web settings and a non-placeholder secret", () => {
    const projectId = "sample-project";
    const keys = generateKeyPairSync("rsa", { modulusLength: 2048 });
    const account = {
      project_id: projectId,
      type: "service_account",
      private_key: keys.privateKey.export({ type: "pkcs8", format: "pem" }),
      client_email: "service@sample-project.iam.gserviceaccount.com",
    };
    const env = {
      FIREBASE_PROJECT_ID: projectId,
      NEXT_PUBLIC_FIREBASE_PROJECT_ID: projectId,
      NEXT_PUBLIC_FIREBASE_API_KEY: "demo-key",
      NEXT_PUBLIC_FIREBASE_APP_ID: "demo-app",
      NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN: "sample-project.firebaseapp.com",
      FIREBASE_SERVICE_ACCOUNT_JSON: JSON.stringify(account),
      VERCEL_ENV: "production",
      CRON_SECRET: crypto.randomUUID(),
    };
    expect(() => checkDeployment(env)).not.toThrow();
    expect(() =>
      checkDeployment({ ...env, GOOGLE_APPLICATION_CREDENTIALS: "/other.json" }),
    ).toThrow();
    for (const name of Object.keys(env).filter((name) => name !== "VERCEL_ENV"))
      expect(() => checkDeployment({ ...env, [name]: "" })).toThrow();
    expect(() =>
      checkDeployment({ ...env, NEXT_PUBLIC_FIREBASE_PROJECT_ID: "other-app" }),
    ).toThrow();
    expect(() => checkDeployment({ ...env, NEXT_PUBLIC_USE_EMULATORS: "true" })).toThrow();
    expect(() => checkDeployment({ ...env, ALLOW_LOCAL_EMULATORS: "true" })).toThrow();
    for (const extra of [
      { NEXT_PUBLIC_FIREBASE_SERVICE_ACCOUNT_JSON: env.FIREBASE_SERVICE_ACCOUNT_JSON },
      { NEXT_PUBLIC_APP_NAME: env.CRON_SECRET },
      { NEXT_PUBLIC_TEST: String(account.private_key) },
      { NEXT_PUBLIC_TEST_PASSWORD: "value" },
      { NODE_TLS_REJECT_UNAUTHORIZED: "0" },
    ])
      expect(() => checkDeployment({ ...env, ...extra })).toThrow();
    expect(() => parseAccount(JSON.stringify(account), "other-app")).toThrow();
    expect(() => parseAccount('{"test-secret": malformed}', projectId)).toThrow(
      /^Invalid Firebase service account or project mismatch\.$/,
    );
    expect(validCronSecret("generate-a-random-secret-of-at-least-32-characters")).toBe(false);
    expect(validCronSecret(" ".repeat(40))).toBe(false);
  });
});

describe("request boundaries", () => {
  it("only trusts the platform address in Vercel and does not trust X-Forwarded-For", () => {
    const headers = new Headers({
      "x-forwarded-for": "192.0.2.1",
      "x-vercel-forwarded-for": "192.0.2.2",
    });
    expect(clientAddress(headers, false)).toBe("shared");
    expect(clientAddress(headers, true)).toBe("192.0.2.2");
    headers.set("x-vercel-forwarded-for", "192.0.2.2, 192.0.2.3");
    expect(clientAddress(headers, true)).toBe("shared");
    headers.set("x-vercel-forwarded-for", "2001:0db8:0:0:0:0:0:1");
    expect(clientAddress(headers, true)).toBe("[2001:db8::1]");
  });
  it("matches loopback browser host and port without trusting forwarding headers", () => {
    const url = "http://localhost:3000/api/workspace/join";
    const origin = "http://127.0.0.1:3000";
    const request = (overrides: Record<string, string>) =>
      new Request(url, {
        headers: { host: "127.0.0.1:3000", origin, ...overrides },
      });
    expect(() => checkOrigin(request({}))).not.toThrow();
    for (const overrides of [
      { origin: "null" },
      { origin: "http://127.0.0.1:3001" },
      { origin: "https://example.test", "x-forwarded-host": "example.test" },
      { "sec-fetch-site": "cross-site" },
      { host: "example.test", origin: "http://example.test" },
    ] as Record<string, string>[])
      expect(() => checkOrigin(request(overrides))).toThrow();
  });
  it("rejects ambiguous MIME types, bad UTF-8, mismatched lengths and oversize byte streams", async () => {
    const request = (headers: Record<string, string>, body: BodyInit = "{}") =>
      new Request("https://app.test", {
        method: "POST",
        headers: { "content-type": "application/json", ...headers },
        body,
      });
    await expect(
      readBody(request({ "content-type": "Application/JSON; charset=UTF-8" })),
    ).resolves.toEqual({});
    for (const content of ["application/jsonp", "application/json; charset=latin1", "text/plain"])
      await expect(readBody(request({ "content-type": content }))).rejects.toMatchObject({
        status: 415,
      });
    await expect(readBody(request({ "content-encoding": "gzip" }))).rejects.toMatchObject({
      status: 415,
    });
    await expect(readBody(request({}, new Uint8Array([34, 255, 34])))).rejects.toMatchObject({
      status: 400,
    });
    await expect(readBody(request({ "content-length": "1" }))).rejects.toMatchObject({
      status: 400,
    });
    await expect(readBody(request({}, '"水水"'), 7)).rejects.toMatchObject({ status: 413 });
    const stream = new ReadableStream({
      start(c) {
        c.enqueue(new Uint8Array(64000));
        c.enqueue(new Uint8Array(1537));
        c.close();
      },
    });
    const streamed = new Request("https://app.test", {
      method: "POST",
      body: stream,
      headers: { "content-type": "application/json" },
      duplex: "half",
    } as RequestInit);
    await expect(readBody(streamed)).rejects.toMatchObject({ status: 413 });
  });
});

describe("safe labels and spreadsheets", () => {
  it("rejects inherited map keys, reserved paths and bidirectional control characters", () => {
    for (const value of [
      ...Object.getOwnPropertyNames(Object.prototype),
      "__internal__",
      "../other",
      "a/b",
      " ",
    ])
      expect(idSchema.safeParse(value).success).toBe(false);
    const data = { name: "水", items: [{ id: "water", name: "水" }] };
    for (const name of ["a\u0000b", "a\u202eb", "\ud800", "a\nb"])
      expect(catalogInputSchema.safeParse({ ...data, name }).success).toBe(false);
    expect(validCode(normalizeCode("ＡＢＣＤ 1234-abcd-5678"))).toBe(true);
    expect(validCode(normalizeCode("a234-5678-g012-3456"))).toBe(false);
  });
  it("keeps real Japanese labels and emoji but rejects names made only of invisible characters", () => {
    const catalog = (name: string, category = "食料・水") =>
      catalogInputSchema.safeParse({ name: "教材", items: [{ id: "item", name, category }] })
        .success;
    for (const value of ["\u200b", "\u2060  \ufeff", "\u2800", "\u3164", "\ufe0f", "\u3099"]) {
      expect(catalog(value)).toBe(false);
      expect(catalog("飲料水", value)).toBe(false);
    }
    expect(catalog("か\u3099ーせ\u3099")).toBe(true);
    expect(catalog("👨‍👩‍👧‍👦")).toBe(true);
    expect(catalog("水", "")).toBe(true);
  });
  it("treats invisible prefixes and Japanese wide operators as formula starts", () => {
    for (const value of [
      "\u200B=1",
      "\ufe0f＝1",
      "＠SUM",
      "＋1",
      "－1",
      " ＝1",
      "\u0000@a",
      "\ufeff\u200c+2",
    ])
      expect(csvCell(value)).toBe("\"'" + value + '"');
    expect(csvFilename("／abc\u202e")).toBe("_abc__集計結果.csv");
    expect(csvFilename("🍎".repeat(90))).toBe("🍎".repeat(50) + "_集計結果.csv");
  });
});
