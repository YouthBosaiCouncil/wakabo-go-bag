import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { verifyLock } from "../scripts/verify-lock.mjs";

const read = (file: string) =>
  JSON.parse(readFileSync(new URL("../" + file, import.meta.url), "utf8"));
const manifest = read("package.json");
const lock = read("package-lock.json");

describe("dependency verification before installation", () => {
  it("checks direct versions and all installed paths, including platform-specific optional packages", () => {
    expect(verifyLock(manifest, lock)).toBe(Object.keys(lock.packages).length - 1);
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
    expect(changed({ version: "0.3.0-beta.4", dev: false }, "node_modules/pg-gateway")).toThrow(
      "version",
    );
  });
});
