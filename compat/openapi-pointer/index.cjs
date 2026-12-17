"use strict";

// The three conversions used by Exegesis 4.3.0 for Firebase Auth's OpenAPI document.
// Work with strings only. Never resolve a path against an object or load a remote reference.
function decode(pointer) {
  if (typeof pointer !== "string") throw new TypeError("Expected a JSON Pointer string.");
  const fragment = pointer.startsWith("#");
  const path = fragment ? pointer.slice(1) : pointer;
  if (!path) return [];
  if (!path.startsWith("/")) throw new ReferenceError("Invalid JSON Pointer.");

  // Preserve encoded slashes within a fragment token and unescape ~0 last (e.g. ~01).
  return path
    .slice(1)
    .split("/")
    .map((token) => {
      const text = fragment ? decodeURIComponent(token) : token;
      return text.replaceAll("~1", "/").replaceAll("~0", "~");
    });
}

function encode(tokens, fragment) {
  if (!Array.isArray(tokens)) throw new TypeError("Expected JSON Pointer tokens.");
  return tokens
    .map((token) => {
      const text = String(token).replaceAll("~", "~0").replaceAll("/", "~1");
      return "/" + (fragment ? encodeURIComponent(text) : text);
    })
    .join("");
}

exports.JsonPointer = { decode };
exports.encodePointer = (tokens) => encode(tokens, false);
exports.encodeUriFragmentIdentifier = (tokens) => "#" + encode(tokens, true);
