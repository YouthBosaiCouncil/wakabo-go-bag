import { parseArgs } from "node:util";
import { isProjectId } from "../src/server/config.ts";
import { OperatorError } from "./private-files.mts";

export const runtimeRoles = ["roles/datastore.user", "roles/firebaseauth.viewer"] as const;

export function parseOperation(args: string[], env: Record<string, string | undefined>) {
  if (
    env.VERCEL ||
    env.VERCEL_ENV ||
    env.FIRESTORE_EMULATOR_HOST ||
    env.FIREBASE_AUTH_EMULATOR_HOST ||
    env.NEXT_PUBLIC_USE_EMULATORS === "true" ||
    env.ALLOW_LOCAL_EMULATORS === "true" ||
    env.NODE_TLS_REJECT_UNAUTHORIZED === "0" ||
    Object.keys(env).some(
      (name) => /^FIREBASE_(?:\w+_URL|CLIENT_ID|CLIENT_SECRET|TOKEN)$/.test(name) && env[name],
    )
  )
    throw new OperatorError(
      "Use a trusted local shell without Firebase API overrides, emulators or deployment settings.",
    );

  const usage = new OperatorError(
    "Choose inspect, policy-check, provision, users, grant-admin, revoke-admin or check-runtime and specify --project=ID.",
  );
  let parsed;
  try {
    parsed = parseArgs({
      args,
      allowPositionals: true,
      tokens: true,
      options: {
        project: { type: "string" },
        uid: { type: "string" },
        apply: { type: "boolean" },
        "create-key": { type: "boolean" },
        "show-emails": { type: "boolean" },
      },
    });
  } catch {
    throw usage;
  }
  const flags = parsed.tokens.filter((token) => token.kind === "option").map((token) => token.name);
  const [mode] = parsed.positionals;
  const {
    project: projectId,
    uid,
    apply,
    "create-key": createKey,
    "show-emails": showEmails,
  } = parsed.values;
  const manageRole = mode === "grant-admin" || mode === "revoke-admin";
  if (
    parsed.positionals.length !== 1 ||
    !isProjectId(projectId) ||
    projectId.startsWith("demo-") ||
    new Set(flags).size !== flags.length ||
    (!manageRole &&
      !["inspect", "policy-check", "provision", "users", "check-runtime"].includes(mode))
  )
    throw usage;
  if (manageRole && (!uid || uid.length > 128 || /[\s\p{Cc}\p{Cf}]/u.test(uid)))
    throw new OperatorError("Role changes require a verified --uid=UID.");
  if (
    (uid !== undefined && !manageRole) ||
    (showEmails && mode !== "users") ||
    (createKey && mode !== "provision")
  )
    throw usage;
  if (!!apply !== (manageRole || mode === "provision"))
    throw new OperatorError("Use --apply only for provision, grant-admin or revoke-admin.");
  return { projectId, mode, uid, createKey, showEmails };
}

type Binding = { role: string; members: string[]; condition?: unknown };
type Policy = { etag?: string; version?: number; bindings?: Binding[] };

// The retrieved etag, conditions and unrelated bindings must survive the update.
export function addRuntimeBindings(policy: Policy, email: string) {
  if (
    !policy.etag ||
    (policy.version !== 3 && policy.bindings?.some((binding) => binding.condition))
  )
    throw new OperatorError("IAM policy revision or conditional bindings could not be verified.");
  const updated = structuredClone(policy);
  updated.bindings ??= [];
  const member = "serviceAccount:" + email;
  // Do not turn an existing conditional grant into an unconditional grant
  // or create a new key for an account with broader direct project access.
  for (const binding of updated.bindings) {
    if (!binding.members.includes(member)) continue;
    if (binding.condition || !runtimeRoles.some((role) => role === binding.role))
      throw new OperatorError(
        "Review the runtime account's conditional or additional direct roles with policy-check first.",
      );
  }
  let changed = false;
  for (const role of runtimeRoles) {
    let binding = updated.bindings.find((value) => value.role === role && !value.condition);
    if (!binding) {
      binding = { role, members: [] };
      updated.bindings.push(binding);
    }
    if (!binding.members.includes(member)) {
      binding.members.push(member);
      changed = true;
    }
  }
  return changed ? updated : null;
}

export function adminClaims(
  user: {
    customClaims?: Record<string, unknown>;
    disabled: boolean;
    providerData: { providerId: string }[];
  },
  grant: boolean,
) {
  const claims = { ...user.customClaims };
  if (grant) {
    if (user.disabled || !user.providerData.some((entry) => entry.providerId === "password"))
      throw new OperatorError("Only an enabled password account can be granted admin access.");
    claims.admin = true;
  } else {
    delete claims.admin;
  }
  return claims;
}
