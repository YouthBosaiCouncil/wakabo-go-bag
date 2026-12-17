import { expect, it } from "vitest";
import { convertLegacy, legacyCatalogId } from "../src/server/legacy";
it("preserves original answer names absent from the current catalog", () => {
  const result = convertLegacy(
    { name: "教材", items: [{ id: "water", name: "飲料水" }] },
    [{ id: "old", data: { selectedItems: ["水"] } }],
    false,
  );
  expect(result.catalog.items.map((i) => i.name)).toEqual(["飲料水", "水"]);
  expect(result.aggregate.submittedCount).toBe(1);
  expect(result.aggregate.counts[result.catalog.items[1].id]).toBe(1);
  expect(result.warnings).toHaveLength(1);
});
it("does not count unsubmitted teams and rejects malformed legacy ballots", () => {
  const list = { name: "教材", items: ["水"] };
  const result = convertLegacy(
    list,
    [
      { id: "a", data: { isSubmitted: false } },
      { id: "b", data: { isSubmitted: true, selectedItems: ["水"] } },
    ],
    true,
  );
  expect(result.aggregate.submittedCount).toBe(1);
  expect(() => convertLegacy(list, [{ id: "c", data: { selectedItems: [42] } }], false)).toThrow();
});

it("redacts source user IDs from warnings and imported answers and keeps external IDs safe", () => {
  const source = "private-identifier";
  const result = convertLegacy(
    { name: "教材", items: [" 水 ", "水"] },
    [{ id: source, data: { selectedItems: ["水", "食料", "食料"] } }],
    false,
  );
  expect(result.catalog.items.map((item) => item.name)).toEqual(["水", "食料"]);
  expect(result.warnings).toHaveLength(2);
  expect(JSON.stringify(result)).not.toContain(source);
  expect(legacyCatalogId("used")).toBe("legacy-used");
  expect(legacyCatalogId("日本語の教材")).toMatch(/^import-[0-9a-f]{24}$/);
  const hashed = legacyCatalogId("日本語の教材");
  expect(legacyCatalogId(hashed.slice(7))).not.toBe(hashed);
  expect(legacyCatalogId("x".repeat(120))).toHaveLength(31);
});
