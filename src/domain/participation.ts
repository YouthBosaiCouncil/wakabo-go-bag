// These rules are also used on the initial participant screen, before
// there is any stored or network input to validate with the full schema.
export const MAX_SELECTION = 10;
export const CODE_LENGTH = 16;

export function normalizeCode(input: string) {
  return input.normalize("NFKC").toUpperCase().replace(/[\s-]/g, "");
}
export function validCode(input: string) {
  return input.length === CODE_LENGTH && /^[A-F0-9]+$/.test(input);
}
export function formatCode(input: string) {
  return (
    normalizeCode(input)
      .match(/.{1,4}/g)
      ?.join(" ") ?? ""
  );
}
