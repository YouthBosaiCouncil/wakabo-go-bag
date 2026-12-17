import { createPrivateKey } from "node:crypto";

// Tests, local development, the migration tool and the API must agree on
// the exact target. The Admin SDK trusts unsigned tokens in emulator mode.
export const localProject = "demo-wakabo";
export const localFirestore = "127.0.0.1:8180";
export const localAuth = "127.0.0.1:9099";

type Environment = Record<string, string | undefined>;

export function isProjectId(value: unknown): value is string {
  return typeof value === "string" && /^[a-z][a-z0-9-]{4,28}[a-z0-9]$/.test(value);
}

export function assertLocal(env: Environment) {
  if (
    env.FIRESTORE_EMULATOR_HOST !== localFirestore ||
    env.FIREBASE_AUTH_EMULATOR_HOST !== localAuth ||
    env.FIREBASE_PROJECT_ID !== localProject ||
    env.NEXT_PUBLIC_FIREBASE_PROJECT_ID !== localProject ||
    env.FIREBASE_SERVICE_ACCOUNT_JSON ||
    env.GOOGLE_APPLICATION_CREDENTIALS ||
    env.VERCEL ||
    env.VERCEL_ENV
  )
    throw new Error(
      "Both loopback emulators and demo-wakabo are required. Do not supply credentials.",
    );
}

export function validCronSecret(secret: string | undefined): secret is string {
  return (
    !!secret &&
    /^[\x21-\x7e]{32,256}$/.test(secret) &&
    secret !== "generate-a-random-secret-of-at-least-32-characters"
  );
}

export function parseAccount(raw: string, projectId: string) {
  try {
    const key = JSON.parse(raw);
    if (
      key.type === "service_account" &&
      key.project_id === projectId &&
      typeof key.client_email === "string" &&
      key.client_email.endsWith("@" + projectId + ".iam.gserviceaccount.com") &&
      typeof key.private_key === "string" &&
      key.private_key.startsWith("-----BEGIN PRIVATE KEY-----") &&
      isProjectId(projectId) &&
      /^[a-z0-9-]+@/.test(key.client_email) &&
      key.client_email.indexOf("@") === key.client_email.lastIndexOf("@")
    ) {
      const parsed = createPrivateKey(key.private_key);
      if (
        parsed.asymmetricKeyType === "rsa" &&
        (parsed.asymmetricKeyDetails?.modulusLength ?? 0) >= 2048
      )
        return {
          projectId,
          clientEmail: key.client_email as string,
          privateKey: key.private_key as string,
        };
    }
  } catch {
    // JSON.parse errors can quote snippets of the service account key.
  }
  throw new Error("Invalid Firebase service account or project mismatch.");
}

export function firebaseConfig(env: Environment) {
  const projectId = env.FIREBASE_PROJECT_ID;
  if (!isProjectId(projectId) || env.NEXT_PUBLIC_FIREBASE_PROJECT_ID !== projectId) {
    throw new Error("Firebase client/server project configuration missing or inconsistent.");
  }
  const emulated = !!(
    env.FIRESTORE_EMULATOR_HOST ||
    env.FIREBASE_AUTH_EMULATOR_HOST ||
    env.NEXT_PUBLIC_USE_EMULATORS === "true"
  );
  if (emulated) {
    assertLocal(env);
    if (
      env.NODE_ENV === "production" &&
      (env.ALLOW_LOCAL_EMULATORS !== "true" || env.NEXT_PUBLIC_USE_EMULATORS !== "true")
    ) {
      throw new Error("Emulators are forbidden for deployed builds.");
    }
    return { projectId, emulated: true };
  }
  if (projectId.startsWith("demo-") || env.ALLOW_LOCAL_EMULATORS === "true") {
    throw new Error("Local configuration requires both emulators.");
  }
  if (env.NODE_TLS_REJECT_UNAUTHORIZED === "0") throw new Error("TLS verification is required.");
  const account = env.FIREBASE_SERVICE_ACCOUNT_JSON
    ? parseAccount(env.FIREBASE_SERVICE_ACCOUNT_JSON, projectId)
    : undefined;
  // Never silently fall back to a workstation login or a metadata server
  // on a checkout that only has the public Web app settings.
  if (!account && (env.VERCEL || env.VERCEL_ENV || !env.GOOGLE_APPLICATION_CREDENTIALS?.trim()))
    throw new Error("Explicit Firebase credentials required.");
  if (account && env.GOOGLE_APPLICATION_CREDENTIALS)
    throw new Error("Specify a single Firebase credential source.");
  return { projectId, emulated: false, account };
}

// Public settings are compiled into the browser bundle. A server started
// with different runtime settings must not initiate browser authentication.
export function workspaceReady(env: Environment, web: Environment) {
  if (
    !web.NEXT_PUBLIC_FIREBASE_PROJECT_ID ||
    !web.NEXT_PUBLIC_FIREBASE_API_KEY?.trim() ||
    !web.NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN?.trim() ||
    !web.NEXT_PUBLIC_FIREBASE_APP_ID?.trim()
  )
    return false;
  try {
    const target = firebaseConfig(env);
    return (
      target.projectId === web.NEXT_PUBLIC_FIREBASE_PROJECT_ID &&
      target.emulated === (web.NEXT_PUBLIC_USE_EMULATORS === "true") &&
      web.NEXT_PUBLIC_FIREBASE_API_KEY === env.NEXT_PUBLIC_FIREBASE_API_KEY &&
      web.NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN === env.NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN &&
      web.NEXT_PUBLIC_FIREBASE_APP_ID === env.NEXT_PUBLIC_FIREBASE_APP_ID
    );
  } catch {
    return false;
  }
}

export function checkDeployment(env: Environment) {
  for (const [key, value] of Object.entries(env)) {
    if (!key.startsWith("NEXT_PUBLIC_") || !value) continue;
    if (
      /(?:SERVICE_ACCOUNT|PRIVATE_KEY|(?:^|_)(?:SECRET|TOKEN)(?:_|$)|CREDENTIALS|PASSWORD)/i.test(
        key,
      ) ||
      /-----BEGIN (?:RSA |EC )?PRIVATE KEY-----/.test(value) ||
      (env.CRON_SECRET &&
        (value === env.CRON_SECRET ||
          (validCronSecret(env.CRON_SECRET) && value.includes(env.CRON_SECRET)))) ||
      value === env.FIREBASE_SERVICE_ACCOUNT_JSON
    )
      throw new Error("A private setting must not be exposed through NEXT_PUBLIC_*.");
  }
  if (env.VERCEL_ENV !== "production" && env.VERCEL_ENV !== "preview" && !env.VERCEL) return;
  const missing = [
    "NEXT_PUBLIC_FIREBASE_API_KEY",
    "NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN",
    "NEXT_PUBLIC_FIREBASE_PROJECT_ID",
    "NEXT_PUBLIC_FIREBASE_APP_ID",
    "FIREBASE_PROJECT_ID",
    "FIREBASE_SERVICE_ACCOUNT_JSON",
  ].filter((name) => !env[name]?.trim());
  if (missing.length) throw new Error("Missing deployment settings: " + missing.join(", "));
  if (env.VERCEL_ENV !== "preview" && !validCronSecret(env.CRON_SECRET)) {
    throw new Error("Configure a random CRON_SECRET of at least 32 ASCII characters.");
  }
  firebaseConfig(env);
}
