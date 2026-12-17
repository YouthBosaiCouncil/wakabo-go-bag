// Run before npm ci. Use only Node built-ins, including when invoked on a clean checkout.
import { readFileSync } from "node:fs";
import { isDeepStrictEqual } from "node:util";

const stable = /^\d+\.\d+\.\d+$/;
const packageName = /^(?:@[a-z0-9-]+\/)?[a-zA-Z0-9][a-zA-Z0-9._-]*$/;
const integrity = /^sha512-[A-Za-z0-9+/]{86}==$/;

function check(condition, message) {
  // Never interpolate repository-supplied URLs, commands or tokens in CI logs.
  if (!condition) throw new Error(message);
}

export function verifyLock(manifest, lock) {
  check(lock.lockfileVersion === 3, "Expected lockfile version 3.");
  for (const group of ["dependencies", "devDependencies"]) {
    check(
      isDeepStrictEqual(lock.packages[""][group], manifest[group]),
      "Manifest and lockfile disagree.",
    );
    for (const [name, version] of Object.entries(manifest[group])) {
      check(
        packageName.test(name) && typeof version === "string" && stable.test(version),
        "Pin each direct dependency to an exact stable version.",
      );
      check(
        lock.packages["node_modules/" + name]?.version === version,
        "Missing or inconsistent direct dependency.",
      );
    }
  }
  check(
    Object.values(manifest.allowScripts).every((allowed) => allowed === false),
    "Install scripts must not be enabled.",
  );
  for (const [location, pkg] of Object.entries(lock.packages)) {
    if (!location) continue;
    const parts = location.split("/node_modules/");
    parts[0] = parts[0].slice("node_modules/".length);
    check(
      location.startsWith("node_modules/") &&
        parts.every((part) => packageName.test(part)) &&
        !pkg.link,
      "Unexpected package location.",
    );
    const installed = parts.at(-1);
    const name = installed === "pglite-2" ? "@electric-sql/pglite" : installed;
    check((pkg.name ?? installed) === name, "Unexpected package alias.");
    // Firebase CLI 16's Data Connect emulator has no stable pg-gateway release.
    const gateway = name === "pg-gateway" && pkg.dev === true && pkg.version === "0.3.0-beta.4";
    check(
      typeof pkg.version === "string" && (stable.test(pkg.version) || gateway),
      "Unreviewed package version.",
    );
    const tarball = name.split("/").at(-1) + "-" + pkg.version + ".tgz";
    check(
      pkg.resolved === "https://registry.npmjs.org/" + name + "/-/" + tarball,
      "Package source must be the canonical npm registry tarball.",
    );
    check(
      typeof pkg.integrity === "string" && integrity.test(pkg.integrity),
      "Missing or invalid package integrity.",
    );
    if (pkg.hasInstallScript)
      check(
        manifest.allowScripts[name] === false,
        "Review and explicitly block new package install scripts.",
      );
  }
  return Object.keys(lock.packages).length - 1;
}

if (import.meta.main) {
  const read = (name) => JSON.parse(readFileSync(new URL("../" + name, import.meta.url), "utf8"));
  const count = verifyLock(read("package.json"), read("package-lock.json"));
  console.log("Verified " + count + " locked npm packages.");
}
