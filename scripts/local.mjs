// A demo application must never inherit Web settings or service credentials
// from the operator's shell. The CLI supplies the actual emulator endpoints.
import { spawn } from "node:child_process";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { localProject } from "../src/server/config.ts";
import { verifyAdapters, verifyEmulators } from "./verify-lock.mjs";

const modes = new Map([
  ["dev", "npm run seed && npm run dev"],
  ["integration", "npm run test:integration"],
  ["browser", "npm run build && npm run seed && playwright test"],
]);
const command = modes.get(process.argv[2]);
if (!command || process.env.VERCEL || process.env.VERCEL_ENV)
  throw new Error("Choose a local emulator task (dev, integration or browser).");

verifyAdapters();
verifyEmulators(JSON.parse(readFileSync(new URL("../firebase.json", import.meta.url), "utf8")));

const env = { ...process.env };
for (const name of Object.keys(env)) {
  if (
    /^(?:FIREBASE_|FIRESTORE_|GCLOUD_|GOOGLE_|NEXT_PUBLIC_FIREBASE_|CRON_SECRET$)/.test(name) &&
    name !== "FIREBASE_EMULATORS_PATH"
  )
    delete env[name];
}
Object.assign(env, {
  // An existing .env.local must not restore real credentials when Next loads.
  FIREBASE_SERVICE_ACCOUNT_JSON: "",
  GOOGLE_APPLICATION_CREDENTIALS: "",
  CRON_SECRET: "",
  FIREBASE_CLI_DISABLE_USAGE: "true",
  FIREBASE_PROJECT_ID: localProject,
  NEXT_PUBLIC_FIREBASE_PROJECT_ID: localProject,
  NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN: localProject + ".firebaseapp.com",
  NEXT_PUBLIC_FIREBASE_API_KEY: "demo-key",
  NEXT_PUBLIC_FIREBASE_APP_ID: "demo-app",
  NEXT_PUBLIC_USE_EMULATORS: "true",
  ALLOW_LOCAL_EMULATORS: "true",
  NEXT_TELEMETRY_DISABLED: "1",
});
const cli = fileURLToPath(import.meta.resolve("firebase-tools/lib/bin/firebase.js"));
const child = spawn(
  process.execPath,
  [cli, "emulators:exec", "--project", localProject, "--only", "auth,firestore", command],
  { env, stdio: "inherit" },
);
child.on("exit", (code) => {
  process.exitCode = code ?? 1;
});
