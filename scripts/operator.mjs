// Operator-only. The application never imports CLI credentials or these privileges.
import { createRequire } from "node:module";
import { setTimeout as delay } from "node:timers/promises";
import { initializeApp, cert } from "firebase-admin/app";
import { getAuth } from "firebase-admin/auth";
import { parseAccount } from "../src/server/config.ts";
import { addRuntimeBindings, adminClaims, parseOperation, runtimeRoles } from "./operations.mts";
import { OperatorError, readRuntime, writePrivate } from "./private-files.mts";

const require = createRequire(import.meta.url);
const print = (record) => console.log(JSON.stringify(record));

async function checkRuntime(projectId) {
  const app = initializeApp({ projectId, credential: cert(await readRuntime(projectId)) });
  const { getFirestore } = await import("firebase-admin/firestore");
  const db = getFirestore(app);
  try {
    const root = db.doc("artifacts/" + projectId + "/public/data");
    const counts = {};
    for (const name of [
      "itemLists",
      "PublicSessions",
      "trainingSessions",
      "v2Catalogs",
      "v2Sessions",
    ])
      counts[name] = (await root.collection(name).count().get()).data().count;
    print({ projectId, counts });
  } finally {
    await db.terminate();
  }
}

async function run() {
  const { projectId, mode, uid, createKey, showEmails } = parseOperation(
    process.argv.slice(2),
    process.env,
  );
  if (mode === "check-runtime") return checkRuntime(projectId);

  const cli = require("firebase-tools/lib/auth.js");
  const account = cli.getGlobalDefaultAccount();
  if (!account?.tokens?.refresh_token)
    throw new OperatorError(
      "Sign in with the project's pinned Firebase CLI first (npm exec --offline -- firebase login).",
    );

  async function getAccessToken() {
    const { access_token } = await cli.getAccessToken(account.tokens.refresh_token, [
      "https://www.googleapis.com/auth/cloud-platform",
    ]);
    if (!access_token) throw new OperatorError("Reauthenticate with the Firebase CLI.");
    return { access_token, expires_in: 300 };
  }

  const saEmail = "wakabo-runtime@" + projectId + ".iam.gserviceaccount.com";
  const project = "https://cloudresourcemanager.googleapis.com/v1/projects/" + projectId;
  const accounts = "https://iam.googleapis.com/v1/projects/" + projectId + "/serviceAccounts";
  const runtime = accounts + "/" + saEmail;
  async function google(url, method = "GET", body) {
    const response = await fetch(url, {
      method,
      redirect: "error",
      signal: AbortSignal.timeout(30_000),
      headers: {
        Authorization: "Bearer " + (await getAccessToken()).access_token,
        "Content-Type": "application/json",
      },
      ...(body ? { body: JSON.stringify(body) } : {}),
    });
    if (response.status === 404 && method === "GET" && url === runtime) return null;
    if (!response.ok) {
      const error = new OperatorError(
        "Google API returned HTTP " + response.status + ". Check project access and retry.",
      );
      if (response.status === 400 && url === project + ":setIamPolicy") {
        const payload = await response.json();
        error.propagating = /service account.+does not exist/i.test(payload.error?.message);
      }
      throw error;
    }
    if (method !== "DELETE") return response.json();
  }
  const getPolicy = () =>
    google(project + ":getIamPolicy", "POST", { options: { requestedPolicyVersion: 3 } });

  if (mode === "policy-check") {
    const policy = await getPolicy();
    print({
      projectId,
      runtimeRoles: (policy.bindings ?? [])
        .filter((binding) => binding.members?.includes("serviceAccount:" + saEmail))
        .map((binding) => ({ role: binding.role, conditional: !!binding.condition })),
    });
  } else if (mode === "inspect") {
    print({ projectId, runtimeServiceAccountExists: !!(await google(runtime)) });
  } else if (mode === "provision") {
    const service = await google(runtime);
    if (!service)
      await google(accounts, "POST", {
        accountId: "wakabo-runtime",
        serviceAccount: { displayName: "Wakabo application runtime" },
      });
    if (service?.disabled) throw new OperatorError("Runtime service account is disabled.");
    const policy = addRuntimeBindings(await getPolicy(), saEmail);
    if (policy) {
      for (let attempt = 0; ; attempt++) {
        try {
          await google(project + ":setIamPolicy", "POST", { policy });
          break;
        } catch (error) {
          if (attempt >= 4 || !error.propagating) throw error;
          await delay(3000 * (attempt + 1));
        }
      }
    }
    let keyPath;
    if (createKey) {
      let created;
      try {
        keyPath = await writePrivate(projectId + "-runtime.json", async () => {
          const key = await google(runtime + "/keys", "POST", {
            privateKeyType: "TYPE_GOOGLE_CREDENTIALS_FILE",
          });
          const keyId = key.name?.split("/").at(-1);
          if (!/^[a-f0-9]{40}$/i.test(keyId))
            throw new OperatorError("Unexpected key ID. Review the runtime account keys.");
          created = runtime + "/keys/" + keyId;
          const raw = Buffer.from(key.privateKeyData, "base64").toString("utf8");
          if (parseAccount(raw, projectId).clientEmail !== saEmail)
            throw new OperatorError("The new key did not match the runtime account.");
          return raw;
        });
      } catch (error) {
        // Roll back only the key returned by this specific creation request.
        if (created) {
          try {
            await google(created, "DELETE");
          } catch {
            throw new OperatorError(
              "Could not save or revoke the new key. Inspect and revoke it immediately.",
            );
          }
        }
        throw error;
      }
    }
    print({ projectId, runtimeServiceAccount: saEmail, keyPath, roles: runtimeRoles });
  } else {
    const auth = getAuth(initializeApp({ projectId, credential: { getAccessToken } }));
    if (mode === "users") {
      let pageToken;
      do {
        const page = await auth.listUsers(1000, pageToken);
        print({
          projectId,
          users: page.users
            .filter((user) => user.providerData.length)
            .map((user) => ({
              uid: user.uid,
              ...(showEmails ? { email: user.email } : {}),
              admin: user.customClaims?.admin === true,
            })),
        });
        pageToken = page.pageToken;
      } while (pageToken);
    } else {
      const grant = mode === "grant-admin";
      const claims = adminClaims(await auth.getUser(uid), grant);
      await auth.setCustomUserClaims(uid, claims);
      try {
        await auth.revokeRefreshTokens(uid);
      } catch {
        throw new OperatorError(
          "Claims changed but token revocation failed. Retry before proceeding.",
        );
      }
      print({ projectId, uid, admin: grant, reauthenticationRequired: true });
    }
  }
}

run().catch((error) => {
  console.error(
    error instanceof OperatorError
      ? error.message
      : error.code === "EEXIST"
        ? "The credential file already exists. No new key was requested."
        : "Operation failed. Check the target project, permissions and state before retrying.",
  );
  process.exitCode = 1;
});
