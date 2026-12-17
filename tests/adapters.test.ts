import { mkdtemp, rm, utimes, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createRequire } from "node:module";
import { describe, expect, it } from "vitest";
import { fileFromSync, blobFrom } from "fetch-blob/from.js";

const require = createRequire(import.meta.url);
const exegesis = createRequire(require.resolve("exegesis"));
const { JsonPointer, encodePointer, encodeUriFragmentIdentifier } = exegesis("json-ptr");

describe("Firebase CLI's OpenAPI reference conversions", () => {
  it("round-trips empty tokens, escaped slashes, literal percent signs and non-ASCII labels", () => {
    const tokens = ["", "授業", "a/b", "~1", "a b", "%2F", "#", "0"];
    const pointer = "//授業/a~1b/~01/a b/%2F/#/0";
    const fragment = "#//%E6%8E%88%E6%A5%AD/a~1b/~01/a%20b/%252F/%23/0";
    expect(encodePointer(tokens)).toBe(pointer);
    expect(encodeUriFragmentIdentifier(tokens)).toBe(fragment);
    expect(JsonPointer.decode(pointer)).toEqual(tokens);
    expect(JsonPointer.decode(fragment)).toEqual(tokens);
    expect(JsonPointer.decode("#/a%2Fb")).toEqual(["a/b"]);
    expect(encodePointer(["paths", 0, "get"])).toBe("/paths/0/get");
  });

  it("handles document roots and invalid references without looking up object properties", () => {
    expect(JsonPointer.decode("")).toEqual([]);
    expect(JsonPointer.decode("#")).toEqual([]);
    expect(encodePointer([])).toBe("");
    expect(encodeUriFragmentIdentifier([])).toBe("#");
    expect(JsonPointer.decode("/__proto__/constructor")).toEqual(["__proto__", "constructor"]);
    expect(() => JsonPointer.decode("https://example.invalid/#/paths")).toThrow(ReferenceError);
    expect(() => JsonPointer.decode("#/%ZZ")).toThrow(URIError);
    expect(() => JsonPointer.decode(null)).toThrow(TypeError);
    expect(() => encodePointer("not tokens")).toThrow(TypeError);
  });
});

it("uses the native DOMException for files changed after fetch-blob created a handle", async () => {
  const folder = await mkdtemp(join(tmpdir(), "wakabo-blob-"));
  try {
    const path = join(folder, "fixture.txt");
    await writeFile(path, "text");
    const handles = [fileFromSync(path), await blobFrom(path)];
    for (const handle of handles) expect(await handle.text()).toBe("text");
    const future = new Date(Date.now() + 10_000);
    await utimes(path, future, future);
    for (const handle of handles) {
      const read = handle.text();
      await expect(read).rejects.toBeInstanceOf(DOMException);
      await expect(read).rejects.toMatchObject({ name: "NotReadableError" });
    }
  } finally {
    await rm(folder, { recursive: true, force: true });
  }
});
