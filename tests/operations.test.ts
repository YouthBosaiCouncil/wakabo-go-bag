import { afterEach, describe, expect, it, vi } from "vitest";
import { chmod, lstat, mkdtemp, readFile, rm, symlink } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { addRuntimeBindings, adminClaims, parseOperation } from "../scripts/operations.mts";
import { readRuntime, writePrivate } from "../scripts/private-files.mts";

describe("operator commands without external access", () => {
  const target = "--project=sample-project";
  const grant = ["grant-admin", target, "--uid=known-user", "--apply"];

  it("requires a single explicit target, consent for mutations and trusted endpoints", () => {
    expect(parseOperation(grant, {})).toMatchObject({ mode: "grant-admin", uid: "known-user" });
    expect(parseOperation(["provision", target, "--apply"], {}).createKey).toBeUndefined();
    expect(parseOperation(["provision", target, "--apply", "--create-key"], {}).createKey).toBe(
      true,
    );
    for (const args of [
      ["inspect"],
      ["users", target, "--apply"],
      ["users", target, "--create-key"],
      ["provision", target],
      ["grant-admin", target, "--apply"],
      ["revoke-admin", target, "--uid=abc"],
      ["users", "--project=demo-wakabo"],
      [...grant, target],
      [...grant, "--uid=someone-else"],
      [...grant, "--unexpected"],
      ["check-runtime", "--project=../../sample-project"],
    ])
      expect(() => parseOperation(args, {})).toThrow();
    for (const name of [
      "VERCEL",
      "FIREBASE_AUTH_EMULATOR_HOST",
      "FIRESTORE_EMULATOR_HOST",
      "FIREBASE_TOKEN_URL",
      "FIREBASE_GOOGLE_URL",
      "FIREBASE_TOKEN",
      "FIREBASE_AUTH_MANAGEMENT_URL",
    ]) {
      expect(() => parseOperation(grant, { [name]: "untrusted" })).toThrow();
    }
  });
  it("does not change conditional grants or overwrite the policy revision", () => {
    const role = "roles/datastore.user";
    const conditional = {
      role,
      members: ["user:other@example.test"],
      condition: { expression: "true" },
    };
    const policy = { etag: "revision", version: 3, bindings: [conditional] };
    const account = "service@example.test";
    const updated = addRuntimeBindings(policy, account)!;
    expect(policy.bindings).toHaveLength(1);
    expect(updated.etag).toBe("revision");
    expect(updated.bindings).toEqual([
      conditional,
      { role, members: ["serviceAccount:" + account] },
      { role: "roles/firebaseauth.viewer", members: ["serviceAccount:" + account] },
    ]);
    expect(addRuntimeBindings(updated, account)).toBeNull();
    expect(() => addRuntimeBindings({ ...policy, version: 1 }, account)).toThrow();
    expect(() => addRuntimeBindings({ version: 3 }, account)).toThrow();
  });
  it("does not widen a runtime account's conditional access or issue a key with extra direct roles", () => {
    const account = "service@example.test";
    const members = ["serviceAccount:" + account];
    for (const binding of [
      { role: "roles/datastore.user", members, condition: { expression: "false" } },
      { role: "roles/editor", members },
    ]) {
      const policy = { etag: "revision", version: 3, bindings: [binding] };
      const before = structuredClone(policy);
      expect(() => addRuntimeBindings(policy, account)).toThrow("policy-check");
      expect(policy).toEqual(before);
    }
  });
  it("grants only enabled password identities, preserves other claims and permits immediate removal", () => {
    const user = {
      disabled: false,
      providerData: [{ providerId: "password" }],
      customClaims: { other: true },
    };
    expect(adminClaims(user, true)).toEqual({ other: true, admin: true });
    expect(() => adminClaims({ ...user, disabled: true }, true)).toThrow();
    expect(() => adminClaims({ ...user, providerData: [] }, true)).toThrow();
    expect(() =>
      adminClaims({ ...user, providerData: [{ providerId: "google.com" }] }, true),
    ).toThrow();
    expect(
      adminClaims(
        { disabled: true, providerData: [], customClaims: { other: true, admin: true } },
        false,
      ),
    ).toEqual({ other: true });
  });
});

describe("operator file safety", () => {
  let dir: string | undefined;
  afterEach(async () => {
    if (dir) await rm(dir, { recursive: true, force: true });
    dir = undefined;
  });
  it("reserves a new private file before invoking credential creation and cleans up failed writes", async () => {
    dir = await mkdtemp(join(tmpdir(), "wakabo-test-"));
    const name = "sample-project-runtime.json";
    const create = vi.fn(async () => "test data");
    await expect(
      writePrivate(
        name,
        async () => {
          throw new Error("cancelled");
        },
        dir,
      ),
    ).rejects.toThrow("cancelled");
    const path = await writePrivate(name, create, dir);
    expect(await readFile(path, "utf8")).toBe("test data");
    if (process.platform !== "win32") expect((await lstat(path)).mode & 0o777).toBe(0o600);
    await expect(writePrivate(name, create, dir)).rejects.toMatchObject({ code: "EEXIST" });
    await expect(writePrivate("../sample.json", create, dir)).rejects.toThrow();
    expect(create).toHaveBeenCalledTimes(1);
  });
  it.runIf(process.platform !== "win32")("rejects symlinks and broad permissions", async () => {
    dir = await mkdtemp(join(tmpdir(), "wakabo-test-"));
    const regular = await writePrivate("other.json", async () => "private", dir);
    await symlink(regular, join(dir, "sample-project-runtime.json"));
    await expect(readRuntime("sample-project", dir)).rejects.toThrow("Symlinks");
    const link = join(dir, "redirect");
    await symlink(dir, link);
    await expect(writePrivate("test.json", async () => "unused", link)).rejects.toThrow("Symlinks");
    await chmod(dir, 0o750);
    await expect(writePrivate("test.json", async () => "unused", dir)).rejects.toThrow(
      "owner-only",
    );
  });
});
