import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { verifyAdapters, verifyEmulators, verifyLock } from "../scripts/verify-lock.mjs";

const read = (file: string) =>
  JSON.parse(readFileSync(new URL("../" + file, import.meta.url), "utf8"));
const manifest = read("package.json");
const lock = read("package-lock.json");

describe("dependency verification before installation", () => {
  it("checks direct versions and all installed paths, including platform-specific optional packages", () => {
    expect(verifyLock(manifest, lock)).toBe(
      Object.keys(lock.packages).filter((key) => lock.packages[key].integrity).length,
    );
    expect(() =>
      verifyLock(
        { ...manifest, dependencies: { ...manifest.dependencies, react: "latest" } },
        lock,
      ),
    ).toThrow("disagree");
    expect(() =>
      verifyLock({ ...manifest, allowScripts: { ...manifest.allowScripts, esbuild: true } }, lock),
    ).toThrow("Install scripts");
  });
  it("rejects untrusted sources without quoting their credentials, weak hashes, links and new install hooks", () => {
    const name = "node_modules/next";
    const changed =
      (extra: Record<string, unknown>, target = name) =>
      () =>
        verifyLock(manifest, {
          ...lock,
          packages: { ...lock.packages, [target]: { ...lock.packages[name], ...extra } },
        });
    expect(changed({ resolved: "https://example.invalid/private-token" })).toThrow(
      /^Package source must be the canonical npm registry tarball\.$/,
    );
    expect(changed({ integrity: "sha1-abc" })).toThrow("integrity");
    expect(changed({ version: "1.2.3" })).toThrow("inconsistent");
    expect(changed({ name: "other-package" })).toThrow("alias");
    expect(changed({ link: true })).toThrow("location");
    expect(changed({}, "node_modules/../node_modules/next")).toThrow("location");
    expect(changed({ hasInstallScript: true })).toThrow("install scripts");
    expect(changed({ deprecated: "unsupported" })).toThrow("deprecated");
    for (const dev of [true, false]) {
      expect(changed({ version: "0.3.0-beta.4", dev }, "node_modules/pg-gateway")).toThrow(
        "stable",
      );
    }
    expect(changed({ version: "0.2.4", dev: false }, "node_modules/pg-gateway")).toThrow(
      "development-only",
    );
    expect(changed({ dependencies: { "json-ptr": "*" } })).toThrow("consumer");
    expect(changed({}, "node_modules/other/node_modules/node-domexception")).toThrow(
      "registry copy",
    );
  });

  it("keeps unverified root declarations and stale overrides out of the install", () => {
    for (const extra of [
      { workspaces: ["*"] },
      { optionalDependencies: { extra: "file:../extra" } },
    ]) {
      expect(() => verifyLock({ ...manifest, ...extra }, lock)).toThrow("root dependency");
    }
    const changed = structuredClone(manifest);
    changed.overrides["exegesis@4.3.0"].glob = "file:other";
    expect(() => verifyLock(changed, lock)).toThrow("pinned registry");
    const unscoped = structuredClone(manifest);
    unscoped.overrides.exegesis = { glob: "14.0.9" };
    expect(() => verifyLock(unscoped, lock)).toThrow("exact installed parent");
  });

  it("only allows the intended private paths, package scopes and adapter consumers", () => {
    for (const [alias, parent] of [
      ["json-ptr", "exegesis@4.3.0"],
      ["node-domexception", "fetch-blob@3.2.0"],
    ]) {
      const redirected = structuredClone(lock);
      redirected.packages["node_modules/" + alias].resolved = "../elsewhere";
      expect(() => verifyLock(manifest, redirected)).toThrow("Local replacement");

      const extra = structuredClone(lock);
      const path = extra.packages["node_modules/" + alias].resolved;
      extra.packages[path].hasInstallScript = true;
      expect(() => verifyLock(manifest, extra)).toThrow("Local replacement");

      const unpinned = structuredClone(manifest);
      delete unpinned.overrides[parent][alias];
      expect(() => verifyLock(unpinned, lock)).toThrow("Local replacement");
    }
  });

  it("rejects tampered code, install hooks and extra local files before installation", () => {
    const temp = mkdtempSync(join(tmpdir(), "wakabo-check-"));
    try {
      cpSync(new URL("../compat", import.meta.url), join(temp, "compat"), { recursive: true });
      verifyAdapters(temp);
      const path = join(temp, "compat", "native-domexception");
      const code = join(path, "index.cjs");
      const approved = readFileSync(code);
      writeFileSync(code, "module.exports = Error;");
      expect(() => verifyAdapters(temp)).toThrow("digest");
      writeFileSync(code, approved);
      const pkg = join(path, "package.json");
      const original = JSON.parse(readFileSync(pkg, "utf8"));
      writeFileSync(pkg, JSON.stringify({ ...original, scripts: { preinstall: "not-allowed" } }));
      expect(() => verifyAdapters(temp)).toThrow("hooks");
      writeFileSync(pkg, JSON.stringify(original));
      writeFileSync(join(path, "other.js"), "");
      expect(() => verifyAdapters(temp)).toThrow("files");
    } finally {
      rmSync(temp, { force: true, recursive: true });
    }
  });

  it("requires a compatibility review before enabling the Data Connect gateway", () => {
    verifyEmulators(read("firebase.json"));
    expect(() => verifyEmulators({ dataconnect: {} })).toThrow("Data Connect");
    expect(() => verifyEmulators({ emulators: { dataconnect: {} } })).toThrow("Data Connect");
  });
});
