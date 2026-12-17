import { signOut } from "firebase/auth";
import { clientAuth, participantUser } from "./firebase";

export class ApiError extends Error {
  constructor(
    public readonly status: number,
    message: string,
  ) {
    super(message);
  }
}

export function messageFor(error: unknown) {
  return error instanceof ApiError
    ? error.message
    : "通信できませんでした。接続を確認して、もう一度お試しください。";
}

type Options = {
  method?: "GET" | "POST" | "PUT" | "DELETE";
  body?: unknown;
  signal?: AbortSignal;
  participant?: boolean;
};

async function request<T>(path: string, options: Options, signal: AbortSignal): Promise<T> {
  signal.throwIfAborted();
  const auth = options.participant ? undefined : clientAuth();
  await auth?.authStateReady();
  const user = auth ? auth.currentUser : await participantUser();
  if (!user) throw new ApiError(401, "もう一度ログインしてください。");
  const token = await user.getIdToken();
  // Auth calls cannot be aborted. A late token must never send a timed-out mutation.
  signal.throwIfAborted();
  const response = await fetch("/api/workspace" + path, {
    method: options.method ?? "GET",
    cache: "no-store",
    credentials: "omit",
    redirect: "error",
    signal,
    headers: {
      Authorization: "Bearer " + token,
      ...(options.body === undefined ? {} : { "Content-Type": "application/json" }),
    },
    ...(options.body === undefined ? {} : { body: JSON.stringify(options.body) }),
  });
  if (auth && auth.currentUser === user && [401, 403].includes(response.status)) {
    await signOut(auth);
  }
  if (options.participant && response.status === 401) {
    // Refresh once for the next explicit join. Do not replay a mutation.
    await user.getIdToken(true).catch(() => undefined);
  }
  const data = await response.json();
  if (!response.ok) {
    const delay = Number(response.headers.get("retry-after"));
    const message = typeof data?.error === "string" ? data.error : "通信できませんでした。";
    if (response.status === 429 && Number.isSafeInteger(delay) && delay > 0 && delay <= 600)
      throw new ApiError(
        429,
        "操作が集中しています。約" + delay + "秒後にもう一度お試しください。",
      );
    throw new ApiError(response.status, message);
  }
  return data as T;
}

export async function api<T>(path: string, options: Options = {}): Promise<T> {
  if (options.signal?.aborted) throw options.signal.reason;
  const controller = new AbortController();
  const cancel = () => controller.abort();
  const timer = setTimeout(cancel, options.method === "DELETE" ? 60_000 : 25_000);
  options.signal?.addEventListener("abort", cancel, { once: true });
  const aborted = new Promise<never>((_, reject) => {
    controller.signal.addEventListener("abort", () => reject(controller.signal.reason), {
      once: true,
    });
  });
  try {
    return await Promise.race([request<T>(path, options, controller.signal), aborted]);
  } finally {
    clearTimeout(timer);
    options.signal?.removeEventListener("abort", cancel);
  }
}
