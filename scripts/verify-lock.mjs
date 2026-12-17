// Runs before npm ci, including on a fresh checkout. Use Node built-ins only.
import { createHash } from "node:crypto";
import { lstatSync, readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { isDeepStrictEqual } from "node:util";

const root = fileURLToPath(new URL("../", import.meta.url));
const read = (path) => JSON.parse(readFileSync(path, "utf8"));
const stable = /^(?:0|[1-9]\d*)\.(?:0|[1-9]\d*)\.(?:0|[1-9]\d*)$/;
const packageName = /^(?:@[a-z0-9-]+\/)?[a-zA-Z0-9][a-zA-Z0-9._-]*$/;
const integrity = /^sha512-[A-Za-z0-9+/]{86}==$/;

// Each alias is consumed by exactly one reviewed parent. Never follow a path
// supplied by the manifest or lockfile when inspecting the source on disk.
const adapters = [
  {
    alias: "json-ptr",
    parent: "exegesis@4.3.0",
    folder: "openapi-pointer",
    dev: true,
    sha256: "0575cc2331a5f8b17a490c9c1e5190aa557b361d5b03c764c258a623ead2b747",
  },
  {
    alias: "node-domexception",
    parent: "fetch-blob@3.2.0",
    folder: "native-domexception",
    dev: false,
    sha256: "0b6b042a20a943971fbef61e35055341760b6c85129088e121e43abe7c3940a2",
  },
];

function check(condition, message) {
  // Never interpolate repository-supplied URLs, commands or tokens in CI logs.
  if (!condition) throw new Error(message);
}

export function verifyAdapters(directory = root) {
  const base = join(directory, "compat");
  check(lstatSync(base).isDirectory(), "Unexpected compatibility directory.");
  for (const { folder, sha256 } of adapters) {
    const path = join(base, folder);
    const files = ["index.cjs", "package.json"];
    check(
      lstatSync(path).isDirectory() &&
        isDeepStrictEqual(readdirSync(path).sort(), files) &&
        files.every((file) => lstatSync(join(path, file)).isFile()),
      "Unexpected local package files or symbolic links.",
    );
    check(
      isDeepStrictEqual(read(join(path, "package.json")), {
        name: "@wakabo/" + folder,
        version: "1.0.0",
        private: true,
        main: "index.cjs",
      }),
      "Local adapters must be private and have no hooks or dependencies.",
    );
    const source = readFileSync(join(path, "index.cjs"), "utf8").replaceAll("\r\n", "\n");
    check(
      createHash("sha256").update(source).digest("hex") === sha256,
      "Review local adapter changes before updating the source digest.",
    );
  }
}

// The stable gateway supports loading the CLI, not Data Connect's embedded
// PGlite server. This project runs Auth and Firestore only.
export function verifyEmulators(config) {
  check(
    !Object.hasOwn(config, "dataconnect") && !Object.hasOwn(config.emulators ?? {}, "dataconnect"),
    "Review the pg-gateway override before adding a Data Connect emulator.",
  );
}

// npm's directory policy permits declarations by the root project. Inspect
// every supported dependency group and override before npm can follow one.
function verifyRoot(manifest, packages) {
  for (const key of [
    "workspaces",
    "optionalDependencies",
    "peerDependencies",
    "bundledDependencies",
    "bundleDependencies",
  ]) {
    check(
      !Object.hasOwn(manifest, key) && !Object.hasOwn(packages[""], key),
      "Review new root dependency groups before installation.",
    );
  }
  check(
    isDeepStrictEqual(manifest.engines, packages[""].engines),
    "Update the locked runtime requirements.",
  );
  for (const [parent, overrides] of Object.entries(manifest.overrides)) {
    const separator = parent.lastIndexOf("@");
    const location = "node_modules/" + parent.slice(0, separator);
    const source = packages[location];
    check(
      separator > 0 &&
        source &&
        source.version === parent.slice(separator + 1) &&
        overrides &&
        typeof overrides === "object" &&
        !Array.isArray(overrides),
      "Scope overrides to the exact installed parent version.",
    );
    for (const [name, version] of Object.entries(overrides)) {
      check(Object.hasOwn(source.dependencies ?? {}, name), "Unknown overridden dependency.");
      if (adapters.some((item) => item.parent === parent && item.alias === name)) continue;
      const dependency = "node_modules/" + name;
      const installed = packages[location + "/" + dependency] ?? packages[dependency];
      check(
        typeof version === "string" && stable.test(version) && installed?.version === version,
        "Override must resolve to the pinned registry version.",
      );
    }
  }
}

export function verifyLock(manifest, lock) {
  check(lock.lockfileVersion === 3, "Expected lockfile version 3.");
  const packages = lock.packages;
  verifyRoot(manifest, packages);
  const localEntries = new Set();
  for (const { alias, folder, parent, dev } of adapters) {
    const path = "compat/" + folder;
    const link = "node_modules/" + alias;
    const group = dev ? "devDependencies" : "dependencies";
    const [name, version] = parent.split("@");
    check(
      manifest[group]?.[alias] === "file:" + path &&
        manifest.overrides?.[parent]?.[alias] === "$" + alias &&
        packages["node_modules/" + name]?.version === version &&
        isDeepStrictEqual(packages[link], { resolved: path, link: true }) &&
        isDeepStrictEqual(packages[path], {
          name: "@wakabo/" + folder,
          version: "1.0.0",
          ...(dev ? { dev: true } : {}),
        }),
      "Local replacement must resolve to the reviewed package and parent.",
    );
    localEntries.add(path);
    localEntries.add(link);
  }
  for (const group of ["dependencies", "devDependencies"]) {
    check(
      isDeepStrictEqual(packages[""][group], manifest[group]),
      "Manifest and lockfile disagree.",
    );
    for (const [name, version] of Object.entries(manifest[group])) {
      if (
        adapters.some((item) => item.alias === name && item.dev === (group === "devDependencies"))
      )
        continue;
      check(
        packageName.test(name) && typeof version === "string" && stable.test(version),
        "Pin each direct dependency to an exact stable version.",
      );
      check(
        packages["node_modules/" + name]?.version === version,
        "Missing or inconsistent direct dependency.",
      );
    }
  }
  check(
    Object.values(manifest.allowScripts).every((allowed) => allowed === false),
    "Install scripts must not be enabled.",
  );
  for (const [location, pkg] of Object.entries(packages)) {
    if (!location || localEntries.has(location)) continue;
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
    check(
      typeof pkg.version === "string" && stable.test(pkg.version),
      "Expected a stable package version.",
    );
    check(!pkg.deprecated, "Replace deprecated packages before installation.");
    if (name === "pg-gateway")
      check(
        pkg.dev === true &&
          pkg.version === "0.2.4" &&
          manifest.devDependencies["firebase-tools"] === "16.0.0" &&
          manifest.overrides?.["firebase-tools@16.0.0"]?.[name] === pkg.version,
        "Review the development-only gateway when updating the Firebase CLI.",
      );
    for (const { alias, parent } of adapters) {
      check(name !== alias, "Unexpected registry copy of a replaced package.");
      if (
        pkg.dependencies?.[alias] ||
        pkg.optionalDependencies?.[alias] ||
        pkg.peerDependencies?.[alias]
      )
        check(name + "@" + pkg.version === parent, "Unreviewed consumer of a local adapter.");
    }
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
  return Object.keys(packages).length - 1 - localEntries.size;
}

if (import.meta.main) {
  verifyAdapters();
  verifyEmulators(read(join(root, "firebase.json")));
  const count = verifyLock(read(join(root, "package.json")), read(join(root, "package-lock.json")));
  console.log(
    "Verified " + count + " registry packages and " + adapters.length + " private adapters.",
  );
}
