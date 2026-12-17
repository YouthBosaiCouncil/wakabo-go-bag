import { describe, expect, it } from "vitest";
import {
  applyBallot,
  ballotSchema,
  catalogInputSchema,
  emptyAggregate,
  normalizeCode,
  restoreBallot,
  validateSelection,
} from "../src/domain/model";
import { csvCell, makeCsv } from "../src/domain/csv";
import { artFor, basicItems, illustrations, practice } from "../src/domain/catalog";
import { matches, matchesItem } from "../src/domain/search";

const items = [{ id: "water", name: "水", category: "", icon: "", description: "" }];
describe("domain invariants", () => {
  it("rejects missing/duplicate/unknown/oversize selections", () => {
    for (const value of [[], ["water", "water"], ["unknown"], Array(11).fill("water")])
      expect(() => validateSelection(items, value)).toThrow();
    expect(() => validateSelection(items, ["water"])).not.toThrow();
  });
  it("rejects injected fields, prototype keys, malformed request IDs and duplicate item IDs", () => {
    expect(ballotSchema.safeParse({ requestId: "bad", selectedItemIds: ["water"] }).success).toBe(
      false,
    );
    expect(
      ballotSchema.safeParse({
        requestId: crypto.randomUUID(),
        selectedItemIds: ["water"],
        ownerUid: "victim",
      }).success,
    ).toBe(false);
    for (const id of ["__proto__", "constructor", "prototype"])
      expect(
        catalogInputSchema.safeParse({
          name: "x",
          items: [{ ...items[0], id }],
        }).success,
      ).toBe(false);
    expect(catalogInputSchema.safeParse({ name: "x", items: [items[0], items[0]] }).success).toBe(
      false,
    );
  });
  it("only restores a pending ballot for the same team, generation and catalog", () => {
    const info = { ...practice, team: { id: "a", teamNumber: 1 } };
    const ballot = {
      requestId: crypto.randomUUID(),
      selectedItemIds: [basicItems[0].id],
      teamId: "a",
      generation: info.session.generation,
    };
    expect(restoreBallot(JSON.stringify(ballot), info)).toEqual(ballot);
    for (const change of [
      { teamId: "b" },
      { generation: 2 },
      { selectedItemIds: ["missing"] },
      { ownerUid: "someone" },
    ])
      expect(() => restoreBallot(JSON.stringify({ ...ballot, ...change }), info)).toThrow();
    expect(() => restoreBallot(JSON.stringify(ballot), practice)).toThrow();
    expect(() => restoreBallot("{", info)).toThrow();
  });
  it("replaces team answers without inflating the denominator", () => {
    const one = applyBallot(emptyAggregate(), null, ["water"]);
    const two = applyBallot(one, ["water"], ["food"]);
    expect(two.submittedCount).toBe(1);
    expect(two.counts).toEqual({ water: 0, food: 1 });
  });
  it("normalizes full width input without stripping arbitrary invalid characters", () => {
    expect(normalizeCode("ａｂｃｄ-１２３４")).toBe("ABCD1234");
    expect(normalizeCode("ABCD/1234")).toBe("ABCD/1234");
  });
  it("escapes CSV delimiters, quotes, newlines and spreadsheet formulas", () => {
    expect(csvCell('水, "食料"\n予備')).toBe('"水, ""食料""\n予備"');
    for (const value of ["=1+1", "+cmd", "-1", "@sum", "  =1", "\t=1", "\r=1"])
      expect(csvCell(value).startsWith("\"'")).toBe(true);
    expect(makeCsv([["水", 1]])).toBe('\uFEFF"水","1"');
  });
});

describe("catalog illustrations", () => {
  it("loads only existing artwork and keeps custom legacy symbols intact", async () => {
    const { access } = await import("node:fs/promises");
    expect(illustrations).toHaveLength(48);
    for (const [key] of illustrations) {
      await access("public/art/" + key + ".webp");
      await access("public/art/small/" + key + ".webp");
    }
    for (const item of basicItems) expect(artFor(item)).toBe(item.id.slice(6));
    expect(artFor({ name: "水（500ml x 4本程度）", icon: "water" })).toBe("water");
    expect(artFor({ name: "食品用ラップ", icon: "package" })).toBe("wrap");
    expect(artFor({ name: "食器", icon: "knife" })).toBeUndefined();
    expect(artFor({ name: "水", icon: "line-water" })).toBeUndefined();
    expect(artFor({ name: "水", icon: "art-../secret" })).toBeUndefined();
  });
});

describe("Japanese search", () => {
  it("matches names, explanations and readings regardless of width or kana script", () => {
    for (const query of ["かいちゅうでんとう", "懐中", "カイチュウデントウ", "ｶｲﾁｭｳ　電池"]) {
      expect(
        basicItems.filter((item) => matchesItem(item, query)).map((item) => item.name),
      ).toEqual(["懐中電灯"]);
    }
    expect(matches("２０２６年 Ａ組・ワーク", "a組  わーく")).toBe(true);
    expect(matches("２０２６年 Ａ組・ワーク", "Ｂ組")).toBe(false);
  });
  it("does not infer a name from a picture reused by a teacher", () => {
    const custom = { ...items[0], name: "コップ", icon: "flashlight" };
    expect(matchesItem(custom, "こっぷ")).toBe(true);
    expect(matchesItem(custom, "かいちゅうでんとう")).toBe(false);
    expect(matchesItem(custom, "その他")).toBe(true);
  });
});
