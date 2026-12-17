// Check the CJS paths and API contracts used by the scoped npm overrides.
// This runs before next build, without Firebase credentials or network access.
import assert from "node:assert/strict";
import { generateKeyPairSync } from "node:crypto";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
require("firebase-admin/auth");
require("firebase-admin/firestore");

const from = (pkg) => createRequire(require.resolve(pkg));
const { publicKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
const jwksClient = from("firebase-admin/auth")("jwks-rsa");
const client = jwksClient({
  jwksUri: "https://example.invalid/",
  fetcher: async () => ({
    keys: [{ ...publicKey.export({ format: "jwk" }), use: "sig", kid: "fixture", alg: "RS256" }],
  }),
});
const key = await client.getSigningKey("fixture");
assert.equal(key.getPublicKey(), publicKey.export({ type: "spki", format: "pem" }));
await assert.rejects(client.getSigningKey("unknown"), { name: "SigningKeyNotFoundError" });

const websocket = from("@firebase/database")("faye-websocket");
assert.equal(
  websocket.isWebSocket({
    method: "GET",
    headers: { connection: "Upgrade", upgrade: "websocket" },
  }),
  true,
);

// Firebase CLI uses these two synchronous APIs when finding source files.
const firebase = from("firebase-tools");
const archiver = createRequire(firebase.resolve("archiver"));
const utils = archiver("archiver-utils");
assert.deepEqual(utils.file.expand("packag?.json"), ["package.json"]);
const exegesis = createRequire(firebase.resolve("exegesis"));
assert.deepEqual(exegesis("glob").sync("packag?.json"), ["package.json"]);
