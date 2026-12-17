import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { readFile } from "node:fs/promises";
import { execFileSync } from "node:child_process";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import {
  assertFails,
  initializeTestEnvironment,
  type RulesTestEnvironment,
} from "@firebase/rules-unit-testing";
import { collection, deleteDoc, doc, getDoc, getDocs, setDoc, updateDoc } from "firebase/firestore";
import { assertLocal, localProject } from "../src/server/config.ts";
import { WorkspaceService } from "../src/server/service";
import { adminAuth, adminDb } from "../src/server/firebase-admin";
import { handle } from "../src/server/http";
import { handleMaintenance } from "../src/server/maintenance";
import { Timestamp } from "firebase-admin/firestore";
import type { Actor } from "../src/domain/model";

const projectId = localProject;
const administrator: Actor = { uid: "admin-user", admin: true };
const participant: Actor = { uid: "participant-a", admin: false };
let env: RulesTestEnvironment;
let service: WorkspaceService;
beforeAll(async () => {
  assertLocal(process.env);
  env = await initializeTestEnvironment({
    projectId,
    firestore: {
      rules: await readFile("firestore.rules", "utf8"),
      host: "127.0.0.1",
      port: 8180,
    },
  });
  service = new WorkspaceService(adminDb(), projectId);
});
beforeEach(async () => {
  await env.clearFirestore();
});
afterAll(async () => {
  await env?.cleanup();
  if (service) await service.db.terminate();
});
// The real .private directory may contain keys and other projects' backups.
function migrate(...flags: string[]) {
  const cwd = mkdtempSync(join(tmpdir(), "wakabo-migration-"));
  try {
    return execFileSync(
      process.execPath,
      [
        "--import",
        import.meta.resolve("tsx"),
        resolve("scripts/migrate.mts"),
        "--project=demo-wakabo",
        ...flags,
      ],
      { env: process.env, cwd, stdio: "pipe", encoding: "utf8", timeout: 20_000 },
    );
  } finally {
    rmSync(cwd, { recursive: true, force: true });
  }
}
const catalogData = {
  name: "教材",
  items: [
    { id: "water", name: "水" },
    { id: "food", name: "食料" },
  ],
};
async function fixture(kind: "public" | "lesson" | "workshop" = "public") {
  const catalog = await service.saveCatalog(administrator, catalogData);
  const { id } = await service.createSession(administrator, {
    name: "防災体験",
    kind,
    itemListId: catalog.id,
    teamCount: 2,
  });
  await service.setStatus(administrator, id, "open");
  if (kind === "public") await service.activatePublic(administrator, id);
  return { id, catalogId: catalog.id };
}
const ballot = (ids = ["water"], teamId: string | null = null) => ({
  requestId: crypto.randomUUID(),
  generation: 1,
  teamId,
  selectedItemIds: ids,
});

describe("direct Firestore boundary", () => {
  for (const identity of ["unauthenticated", "anonymous", "ordinary", "admin"])
    it(`denies every direct read/write for ${identity}`, async () => {
      const db =
        identity === "unauthenticated"
          ? env.unauthenticatedContext().firestore()
          : env
              .authenticatedContext(identity, {
                admin: identity === "admin",
                firebase: {
                  sign_in_provider: identity === "anonymous" ? "anonymous" : "password",
                },
              })
              .firestore();
      for (const path of [
        "itemLists/x",
        "trainingSessions/x/participants/victim",
        "PublicSessions/x/teams/one",
        "v2Sessions/x/answers/victim",
        "v2Invites/secret",
      ]) {
        const ref = doc(db, `${service.root.path}/${path}`);
        await env.withSecurityRulesDisabled(async (context) =>
          setDoc(doc(context.firestore(), ref.path), { name: "protected" }),
        );
        await assertFails(getDoc(ref));
        await assertFails(setDoc(ref, { ownerUid: identity }));
        await assertFails(updateDoc(ref, { name: "changed" }));
        await assertFails(deleteDoc(ref));
      }
      await assertFails(getDocs(collection(db, `${service.root.path}/v2Sessions`)));
    });
});
describe("server workflows", () => {
  it("rejects anonymous and ordinary users on all admin service operations", async () => {
    await expect(service.listCatalogs(participant)).rejects.toMatchObject({
      status: 403,
    });
    await expect(service.saveCatalog(participant, catalogData)).rejects.toMatchObject({
      status: 403,
    });
    await expect(service.createSession(participant, {})).rejects.toMatchObject({
      status: 403,
    });
    await expect(service.deleteSession(participant, "victim")).rejects.toMatchObject({
      status: 403,
    });
    await expect(service.activatePublic(participant, "victim")).rejects.toMatchObject({
      status: 403,
    });
  });
  it("preserves deliberate same-device ballots but deduplicates retries and concurrent retries", async () => {
    const { id } = await fixture();
    await service.join(participant);
    const first = ballot();
    await Promise.all([
      service.submit(participant, id, first),
      service.submit(participant, id, first),
    ]);
    await service.submit(participant, id, ballot(["food"]));
    const result = await service.results(participant, id);
    expect(result.aggregate.submittedCount).toBe(2);
    expect(result.aggregate.counts).toEqual({ water: 1, food: 1 });
    await expect(
      service.submit(participant, id, { ...first, selectedItemIds: ["food"] }),
    ).rejects.toMatchObject({ status: 409 });
    expect(JSON.stringify(result)).not.toMatch(/ownerUid|accessCode|participant-a|selectedItemIds/);
  });
  it("does not retain raw UIDs or extra copies of current or superseded ballots in receipts", async () => {
    const { id } = await fixture("lesson");
    const [team] = await service.listTeams(administrator, id);
    await service.join(participant, team.accessCode);
    const votes = ["water", "water", "food"].map((item) => ballot([item], team.id));
    for (const vote of votes) await service.submit(participant, id, vote);
    const ref = service.session(id);
    const answers = await ref.collection("answers").get();
    const receipts = await ref.collection("receipts").get();
    expect(answers.size).toBe(1);
    expect(answers.docs[0].data()).toEqual({
      selectedItemIds: ["food"],
      teamId: team.id,
      generation: 1,
      submittedAt: expect.any(String),
    });
    expect(receipts.size).toBe(3);
    const digests = new Set();
    for (const doc of receipts.docs) {
      expect(doc.data()).toEqual({
        selectionDigest: expect.stringMatching(/^[0-9a-f]{64}$/),
        submittedAt: expect.any(String),
      });
      digests.add(doc.get("selectionDigest"));
    }
    expect(digests.size).toBe(3);
    await expect(service.submit(participant, id, votes[0])).resolves.toMatchObject({
      replayed: true,
    });
    expect((await service.results(participant, id)).aggregate.counts).toEqual({
      water: 0,
      food: 1,
    });
  });
  it("accepts exact pre-upgrade retries and rejects changed payloads even after closing", async () => {
    const { id } = await fixture();
    await service.join(participant);
    const first = ballot(["water", "food"]);
    await service.submit(participant, id, first);
    const [receipt] = (await service.session(id).collection("receipts").get()).docs;
    await receipt.ref.set({
      selectedItemIds: first.selectedItemIds,
      submittedAt: receipt.get("submittedAt"),
    });
    await service.setStatus(administrator, id, "closed");
    await expect(service.submit(participant, id, first)).resolves.toEqual({
      submitted: true,
      replayed: true,
    });
    await expect(
      service.submit(participant, id, { ...first, selectedItemIds: ["food", "water"] }),
    ).rejects.toMatchObject({ status: 409 });
    expect((await service.results(participant, id)).aggregate.submittedCount).toBe(1);
  });
  it("rejects empty, duplicate, unknown, non-string, forged and oversize ballots", async () => {
    const { id } = await fixture();
    await service.join(participant);
    for (const ids of [
      [],
      ["water", "water"],
      ["bad"],
      ["__proto__"],
      [42],
      Array(11).fill("water"),
    ])
      await expect(
        service.submit(participant, id, {
          ...ballot(),
          selectedItemIds: ids,
        }),
      ).rejects.toThrow();
    await expect(
      service.submit(participant, id, {
        ...ballot(),
        ownerUid: "victim",
        teamId: "fake",
      }),
    ).rejects.toThrow();
    expect((await service.results(participant, id)).aggregate.submittedCount).toBe(0);
  });
  it("requires membership, prevents cross-session access, rejects closed joins/submissions", async () => {
    const { id } = await fixture();
    await expect(service.submit(participant, id, ballot())).rejects.toMatchObject({ status: 403 });
    await expect(service.results(participant, id)).rejects.toMatchObject({
      status: 403,
    });
    await service.join(participant);
    await service.setStatus(administrator, id, "closed");
    await expect(service.submit(participant, id, ballot())).rejects.toMatchObject({ status: 409 });
    await expect(service.join(participant)).rejects.toMatchObject({
      status: 404,
    });
    const other = await fixture();
    await expect(service.submit(participant, other.id, ballot())).rejects.toMatchObject({
      status: 403,
    });
  });
  it("creates all teams atomically, uses private indexed codes and replaces team ballots", async () => {
    const { id } = await fixture("lesson");
    const teams = await service.listTeams(administrator, id);
    expect(teams).toHaveLength(2);
    expect(new Set(teams.map((t) => t.accessCode)).size).toBe(2);
    const info = await service.join(participant, teams[0].accessCode);
    expect(info.team?.id).toBe(teams[0].id);
    await service.submit(participant, id, ballot(["water"], teams[0].id));
    await service.submit(participant, id, ballot(["food"], teams[0].id));
    expect((await service.results(participant, id)).aggregate).toMatchObject({
      submittedCount: 1,
      counts: { water: 0, food: 1 },
    });
    expect((await service.session(id).collection("answers").get()).docs[0].id).toBe(teams[0].id);
    await expect(service.join(participant, "1234")).rejects.toMatchObject({
      status: 400,
    });
  });
  it("binds parallel lesson tabs to their respective teams and receipt scopes", async () => {
    const { id } = await fixture("lesson");
    const teams = await service.listTeams(administrator, id);
    await service.join(participant, teams[0].accessCode);
    await expect(
      service.submit(participant, id, ballot(["water"], teams[1].id)),
    ).rejects.toMatchObject({ status: 403 });
    await service.join(participant, teams[1].accessCode);
    const first = ballot(["water"], teams[0].id);
    await service.submit(participant, id, first);
    await service.submit(participant, id, {
      ...first,
      teamId: teams[1].id,
      selectedItemIds: ["food"],
    });
    await service.submit(participant, id, first);
    expect(
      (await service.session(id).collection("answers").doc(teams[0].id).get()).data()!
        .selectedItemIds,
    ).toEqual(["water"]);
    expect(
      (await service.session(id).collection("answers").doc(teams[1].id).get()).data()!
        .selectedItemIds,
    ).toEqual(["food"]);
    expect((await service.results(participant, id)).aggregate).toMatchObject({
      submittedCount: 2,
      counts: { water: 1, food: 1 },
    });
    await expect(
      service.submit(participant, id, {
        ...ballot(["water"], teams[0].id),
        generation: 99,
      }),
    ).rejects.toMatchObject({ status: 403 });
  });
  it("imports used and unused catalogs and historical ballots without deleting source data", async () => {
    await service.root
      .collection("itemLists")
      .doc("used")
      .set({ name: "教材", items: ["水"] });
    await service.root
      .collection("itemLists")
      .doc("unused")
      .set({ name: "未使用教材", items: ["食料"] });
    const old = service.root.collection("PublicSessions").doc("legacy-session");
    await old.set({ name: "過去の授業", itemListId: "used" });
    await old
      .collection("participants")
      .doc("one")
      .set({ selectedItems: ["水"] });
    const run = () => migrate("--apply");
    expect(migrate()).toContain('"mode":"dry-run"');
    expect((await service.listSessions(administrator)).sessions).toHaveLength(0);
    expect(run()).toContain('"answers":1');
    expect((await service.listCatalogs(administrator)).entries.map((c) => c.name).sort()).toEqual(
      ["教材", "未使用教材"].sort(),
    );
    const imported = (await service.listSessions(administrator)).sessions[0];
    expect((await service.results(administrator, imported.id)).aggregate.submittedCount).toBe(1);
    expect((await old.collection("participants").get()).size).toBe(1);
    expect(run()).toContain('"sessions":0');
    await expect(service.setStatus(administrator, imported.id, "open")).rejects.toMatchObject({
      status: 409,
    });
  });
  it("avoids duplicate imports of legacy catalogs with previously incompatible IDs", async () => {
    const source = "学級1";
    await service.root
      .collection("itemLists")
      .doc(source)
      .set({ name: "教材", items: ["水"] });
    const previous = service.catalogs().doc("legacy-" + source);
    await previous.set({ marker: true });
    expect(() => migrate("--apply")).toThrow("incompatible ID");
    expect((await previous.get()).get("marker")).toBe(true);
    expect((await service.catalogs().get()).size).toBe(1);
    await previous.delete();
    expect(migrate("--apply")).toContain('"catalogs":1');
    const [catalog] = (await service.listCatalogs(administrator)).entries;
    expect((await service.getCatalog(administrator, catalog.id)).name).toBe("教材");
    expect(migrate("--apply")).toContain('"catalogs":0');
  });
  it("continues the active public session with existing counts and fresh authenticated ballots", async () => {
    await service.root
      .collection("itemLists")
      .doc("catalog")
      .set({ name: "教材", items: ["水"] });
    const old = service.root.collection("PublicSessions").doc("active");
    await old.set({ name: "開催中", itemListId: "catalog", isActive: true });
    await old
      .collection("participants")
      .doc("one")
      .set({ selectedItems: ["水"] });
    const run = () => migrate("--apply", "--continue-public");
    expect(run()).toContain('"continuedPublicSessions":1');
    const info = await service.join(participant);
    expect(info.session.status).toBe("open");
    expect((await service.results(participant, info.session.id)).aggregate.submittedCount).toBe(1);
    await service.submit(participant, info.session.id, ballot([info.session.catalog.items[0].id]));
    expect((await service.results(participant, info.session.id)).aggregate.submittedCount).toBe(2);
    await service.setStatus(administrator, info.session.id, "closed");
    expect(run()).toContain('"sessions":0');
    expect((await service.pointer().get()).data()!.activeSessionId).toBeNull();
    expect((await service.session(info.session.id).get()).data()!.status).toBe("closed");
  });
  it("refuses to replace an existing public session when migrating a different active source", async () => {
    const current = await fixture();
    await service.root
      .collection("itemLists")
      .doc("used")
      .set({ name: "教材", items: ["水"] });
    await service.root
      .collection("PublicSessions")
      .doc("active")
      .set({ name: "旧ワーク", itemListId: "used", isActive: true });
    expect(() => migrate("--apply", "--continue-public")).toThrow("active v2 session");
    expect((await service.pointer().get()).get("activeSessionId")).toBe(current.id);
    expect((await service.listCatalogs(administrator)).entries).toHaveLength(1);
  });
  it("keeps historical labels and votes fixed after catalog edit/deletion", async () => {
    const { id, catalogId } = await fixture();
    await service.join(participant);
    await service.submit(participant, id, ballot());
    await service.saveCatalog(
      administrator,
      { ...catalogData, version: 1, items: [{ id: "water", name: "飲料水" }] },
      catalogId,
    );
    await expect(
      service.saveCatalog(administrator, { ...catalogData, version: 1 }, catalogId),
    ).rejects.toMatchObject({ status: 409 });
    await service.deleteCatalog(administrator, catalogId);
    const result = await service.results(participant, id);
    expect(result.session.catalog.items[0].name).toBe("水");
    expect(result.aggregate.counts.water).toBe(1);
  });
  it("serializes activation to one pointer and stops ballots to a displaced public session", async () => {
    const a = await fixture();
    await service.join(participant);
    const b = await fixture();
    await Promise.all([
      service.activatePublic(administrator, a.id),
      service.activatePublic(administrator, b.id),
    ]);
    const current = (await service.pointer().get()).data()!.activeSessionId;
    expect([a.id, b.id]).toContain(current);
    const old = current === a.id ? b.id : a.id;
    await service
      .member(service.session(old), participant.uid)
      .set({ generation: 1, teamId: null, teamNumber: null });
    expect((await service.results(participant, old)).session.status).toBe("closed");
    expect((await service.results(administrator, current)).session.status).toBe("open");
    await expect(service.submit(participant, old, ballot())).rejects.toMatchObject({ status: 409 });
  });
  it("does not lose counts during concurrent submissions", async () => {
    const { id } = await fixture();
    await service.join(participant);
    await Promise.all(Array.from({ length: 6 }, () => service.submit(participant, id, ballot())));
    expect((await service.results(participant, id)).aggregate).toMatchObject({
      submittedCount: 6,
      counts: { water: 6 },
    });
  });
  it("accepts an entire 50-team class concurrently, including identical retries and replacements", async () => {
    const { id: itemListId } = await service.saveCatalog(administrator, catalogData);
    const { id } = await service.createSession(administrator, {
      name: "全チーム",
      kind: "lesson",
      itemListId,
      teamCount: 50,
    });
    await service.setStatus(administrator, id, "open");
    const teams = await service.listTeams(administrator, id);
    expect(teams).toHaveLength(50);
    const participants = teams.map((team) => ({
      actor: { uid: "test-team-" + team.teamNumber, admin: false },
      code: team.accessCode,
      first: ballot(["water", "food"], team.id),
      replacement: ballot(["food"], team.id),
    }));
    await Promise.all(participants.map(({ actor, code }) => service.join(actor, code)));
    await Promise.all(participants.map(({ actor, first }) => service.submit(actor, id, first)));
    expect((await service.results(administrator, id)).aggregate).toMatchObject({
      submittedCount: 50,
      counts: { water: 50, food: 50 },
    });
    const retries = await Promise.all(
      participants.map(({ actor, first }) => service.submit(actor, id, first)),
    );
    expect(retries.every((v) => v.replayed)).toBe(true);
    await Promise.all(
      participants.map(({ actor, replacement }) => service.submit(actor, id, replacement)),
    );
    expect((await service.results(participants[0].actor, id)).aggregate).toMatchObject({
      submittedCount: 50,
      counts: { water: 0, food: 50 },
    });
    expect((await service.session(id).collection("answers").get()).size).toBe(50);
    expect((await service.session(id).collection("receipts").get()).size).toBe(100);
  });
  it("rolls back the answer and receipt when the aggregate is missing", async () => {
    const { id } = await fixture();
    await service.join(participant);
    const session = service.session(id);
    await session.collection("aggregates").doc("current").delete();
    await expect(service.submit(participant, id, ballot())).rejects.toThrow();
    expect((await session.collection("answers").get()).empty).toBe(true);
    expect((await session.collection("receipts").get()).empty).toBe(true);
  });
  it("recursively deletes answers, members, receipts and invite indexes and supports retries", async () => {
    const { id } = await fixture("workshop");
    const code = (await service.session(id).get()).data()!.accessCode;
    await service.join(participant, code);
    await service.submit(participant, id, ballot());
    await service.deleteSession(administrator, id);
    await service.deleteSession(administrator, id);
    expect((await service.session(id).get()).exists).toBe(false);
    expect(await service.session(id).listCollections()).toHaveLength(0);
    await expect(service.join(participant, code)).rejects.toMatchObject({
      status: 404,
    });
  });
  it("never deletes unmarked children or exposes codes from missing, archived or deleting sessions", async () => {
    const { id, catalogId } = await fixture("lesson");
    const ref = service.session(id);
    await ref.update({ legacySource: "old" });
    await expect(service.listTeams(administrator, id)).rejects.toMatchObject({ status: 404 });
    await ref.update({ legacySource: null, status: "deleting" });
    await expect(service.invitations(administrator, id)).rejects.toMatchObject({ status: 404 });
    await expect(service.listTeams(administrator, id)).rejects.toMatchObject({ status: 404 });
    await ref.delete();
    await service.catalogs().doc(catalogId).delete();
    await service.deleteSession(administrator, id);
    await service.deleteCatalog(administrator, catalogId);
    expect((await ref.collection("teams").get()).size).toBe(2);
    expect((await service.catalogs().doc(catalogId).collection("versions").get()).size).toBe(1);
    await expect(service.listTeams(administrator, id)).rejects.toMatchObject({ status: 404 });
  });
  it("retains a closed parent after an interrupted recursive delete so an administrator can resume", async () => {
    const { id, catalogId } = await fixture();
    await service.join(participant);
    const fail = vi.spyOn(service.db, "recursiveDelete");
    try {
      fail.mockRejectedValueOnce(new Error("interrupted"));
      await expect(service.deleteSession(administrator, id)).rejects.toThrow("interrupted");
      expect((await service.session(id).get()).get("status")).toBe("deleting");
      expect((await service.pointer().get()).get("activeSessionId")).toBeNull();
      await expect(service.setStatus(administrator, id, "open")).rejects.toMatchObject({
        status: 404,
      });
      await expect(service.submit(participant, id, ballot())).rejects.toMatchObject({
        status: 409,
      });
      fail.mockRejectedValueOnce(new Error("interrupted"));
      await expect(service.deleteCatalog(administrator, catalogId)).rejects.toThrow("interrupted");
      expect((await service.catalogs().doc(catalogId).get()).get("deleting")).toBe(true);
      await expect(service.getCatalog(administrator, catalogId)).rejects.toMatchObject({
        status: 404,
      });
    } finally {
      fail.mockRestore();
    }
    await service.deleteSession(administrator, id);
    await service.deleteCatalog(administrator, catalogId);
    expect(await service.session(id).listCollections()).toHaveLength(0);
    expect((await service.session(id).get()).exists).toBe(false);
    expect((await service.catalogs().doc(catalogId).get()).exists).toBe(false);
  });
  for (const kind of ["lesson", "workshop"] as const) {
    it(
      "invalidates prior invitations and membership on " + kind + " rotation without losing totals",
      async () => {
        const { id } = await fixture(kind);
        await expect(service.invitations(participant, id)).rejects.toMatchObject({ status: 403 });
        await expect(service.rotateCodes(participant, id, 1)).rejects.toMatchObject({
          status: 403,
        });
        const before = await service.invitations(administrator, id);
        const { team } = await service.join(participant, before[0].accessCode);
        const original = ballot(["water"], team?.id);
        await service.submit(participant, id, original);
        const page = await service.listSessions(administrator);
        expect(JSON.stringify(page)).not.toMatch(/accessCode|description|items|selectedItemIds/);
        await service.rotateCodes(administrator, id, 1);
        await expect(service.rotateCodes(administrator, id, 1)).rejects.toMatchObject({
          status: 409,
        });
        const after = await service.invitations(administrator, id);
        expect(after.length).toBe(kind === "lesson" ? 2 : 1);
        for (const [i, invite] of before.entries()) {
          expect(invite.accessCode).not.toBe(after[i].accessCode);
          expect((await service.invite(invite.accessCode).get()).exists).toBe(false);
          await expect(service.join(participant, invite.accessCode)).rejects.toMatchObject({
            status: 404,
          });
        }
        await expect(service.results(participant, id)).rejects.toMatchObject({ status: 403 });
        await expect(service.submit(participant, id, original)).rejects.toMatchObject({
          status: 403,
        });
        const info = await service.join(participant, after[0].accessCode);
        expect(info.session.generation).toBe(2);
        expect(info.team).toEqual(team);
        await expect(service.submit(participant, id, original)).rejects.toMatchObject({
          status: 403,
        });
        await service.submit(participant, id, {
          ...original,
          selectedItemIds: ["food"],
          generation: 2,
        });
        const result = await service.results(participant, id);
        expect(result.aggregate.submittedCount).toBe(kind === "lesson" ? 1 : 2);
        expect(result.aggregate.counts).toEqual({ water: kind === "lesson" ? 0 : 1, food: 1 });
      },
    );
  }
  it("checks the invitation against the session or team and projects nested data", async () => {
    const { id } = await fixture("lesson");
    const [first, second] = await service.listTeams(administrator, id);
    const fakeCode = "0123456789ABCDEF";
    await service
      .invite(fakeCode)
      .set({ sessionId: id, generation: 1, teamId: second.id, teamNumber: first.teamNumber });
    await expect(service.join(participant, fakeCode)).rejects.toMatchObject({ status: 404 });
    await service.session(id).update({ "catalog.private": "hidden" });
    await service
      .session(id)
      .collection("aggregates")
      .doc("current")
      .update({ private: "hidden", "counts.extra": 123 });
    const info = await service.join(participant, first.accessCode);
    const result = await service.results(participant, id);
    expect(JSON.stringify({ info, result })).not.toMatch(/accessCode|hidden|extra/);
  });
  it("paginates summaries with equal timestamps and checks versions when starting a session", async () => {
    const batch = service.db.batch();
    for (let i = 0; i < 31; i++)
      batch.set(service.catalogs().doc("cat-" + i), {
        ...catalogData,
        version: 1,
        createdAt: "2026-10-01T00:00:00.000Z",
      });
    await batch.commit();
    const page = await service.listCatalogs(administrator);
    const more = await service.listCatalogs(administrator, page.nextCursor!);
    expect(page.entries).toHaveLength(30);
    expect(more.entries).toHaveLength(1);
    expect(more.nextCursor).toBeNull();
    expect(new Set([...page.entries, ...more.entries].map((entry) => entry.id)).size).toBe(31);
    expect(page.entries[0]).not.toHaveProperty("items");
    const id = page.entries[0].id;
    await expect(service.getCatalog(participant, id)).rejects.toMatchObject({ status: 403 });
    expect((await service.getCatalog(administrator, id)).items).toHaveLength(2);
    await expect(
      service.createSession(administrator, {
        name: "テスト",
        kind: "public",
        itemListId: id,
        catalogVersion: 2,
      }),
    ).rejects.toMatchObject({ status: 409 });
    await expect(
      service.saveCatalog(administrator, {
        ...catalogData,
        items: [catalogData.items[0], { id: "next", name: " 水 " }],
      }),
    ).rejects.toMatchObject({ status: 400 });
  });
  it("serializes a shared counter without dropping requests or relaxing its limit", async () => {
    const services = [service, new WorkspaceService(service.db, projectId)];
    const attempts = await Promise.allSettled(
      Array.from({ length: 50 }, (_, i) => services[i % 2].rateLimit("shared", 41)),
    );
    expect(attempts.filter((r) => r.status === "fulfilled")).toHaveLength(41);
    for (const result of attempts) {
      if (result.status === "rejected") expect(result.reason).toMatchObject({ status: 429 });
    }
    await expect(service.rateLimit("shared", 41)).rejects.toMatchObject({ status: 429 });
    await expect(service.rateLimit("other", 41)).resolves.toBeUndefined();
  });
  it("enforces distributed rate limits", async () => {
    await service.rateLimit("test", 1);
    await expect(service.rateLimit("test", 1)).rejects.toMatchObject({
      status: 429,
    });
  });
});

describe("HTTP authentication and input boundary", () => {
  it("protects scheduled cleanup and deletes only expired rate limits", async () => {
    const oldSecret = process.env.CRON_SECRET;
    process.env.CRON_SECRET = "test-only-maintenance-secret-with-32-characters";
    try {
      const url = "http://localhost/api/maintenance";
      expect((await handleMaintenance(new Request(url))).status).toBe(401);
      expect(
        (await handleMaintenance(new Request(url, { headers: { authorization: "Bearer forged" } })))
          .status,
      ).toBe(401);
      const limits = service.root.collection("v2RateLimits");
      await limits.doc("expired").set({ expiresAt: Timestamp.fromMillis(Date.now() - 60_000) });
      await limits.doc("active").set({ expiresAt: Timestamp.fromMillis(Date.now() + 60_000) });
      const result = await handleMaintenance(
        new Request(url, {
          headers: { authorization: `Bearer ${process.env.CRON_SECRET}` },
        }),
      );
      expect(result.status).toBe(200);
      expect(await result.json()).toEqual({ deleted: 1, hasMore: false });
      expect((await limits.doc("active").get()).exists).toBe(true);
      expect((await limits.doc("expired").get()).exists).toBe(false);
    } finally {
      if (oldSecret === undefined) delete process.env.CRON_SECRET;
      else process.env.CRON_SECRET = oldSecret;
    }
  });
  async function token(admin: boolean) {
    const email = `${crypto.randomUUID()}@example.test`;
    const password = "test-only-strong-password";
    const endpoint = "http://127.0.0.1:9099/identitytoolkit.googleapis.com/v1/accounts:";
    const options: RequestInit = {
      method: "POST",
      redirect: "error",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ email, password, returnSecureToken: true }),
    };
    const signed = await (await fetch(`${endpoint}signUp?key=demo`, options)).json();
    if (admin) await adminAuth().setCustomUserClaims(signed.localId, { admin: true });
    return (await (await fetch(`${endpoint}signInWithPassword?key=demo`, options)).json())
      .idToken as string;
  }
  it("rejects missing/forged tokens before touching administrative data", async () => {
    for (const headers of [{}, { authorization: "Bearer forged" }] as Record<string, string>[]) {
      const response = await handle(
        new Request("http://localhost/api/workspace/catalogs", { headers }),
        ["catalogs"],
      );
      expect(response.status).toBe(401);
    }
  });
  it("rejects a signed ordinary account and accepts only an explicit admin claim", async () => {
    const ordinary = await token(false);
    const admin = await token(true);
    expect(
      (
        await handle(
          new Request("http://localhost/api/workspace/catalogs", {
            headers: { authorization: `Bearer ${ordinary}` },
          }),
          ["catalogs"],
        )
      ).status,
    ).toBe(403);
    const response = await handle(
      new Request("http://localhost/api/workspace/catalogs", {
        headers: { authorization: `Bearer ${admin}` },
      }),
      ["catalogs"],
    );
    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toContain("no-store");
  });
  it("refuses a stale admin claim even if the old token has not yet expired", async () => {
    const original = await token(true);
    const decoded = await adminAuth().verifyIdToken(original, true);
    await adminAuth().setCustomUserClaims(decoded.uid, {});
    const response = await handle(
      new Request("http://localhost/api/workspace/admin", {
        headers: { authorization: "Bearer " + original },
      }),
      ["admin"],
    );
    expect(response.status).toBe(403);
  });
  it("fails closed on disabled users, unknown routes and unexpected mutation bodies", async () => {
    const original = await token(true);
    const request = (method: string, body?: string) =>
      new Request("http://localhost/api/workspace/", {
        method,
        headers: { authorization: "Bearer " + original },
        body,
      });
    expect((await handle(request("POST"), ["sessions", "x", "invalid"])).status).toBe(404);
    expect((await handle(request("POST"), ["join", "trailing"])).status).toBe(404);
    expect((await handle(request("POST"), ["sessions/x/open"])).status).toBe(404);
    expect((await handle(request("POST", "{}"), ["sessions", "x", "open"])).status).toBe(413);
    const { uid } = await adminAuth().verifyIdToken(original);
    await adminAuth().updateUser(uid, { disabled: true });
    const response = await handle(request("GET"), ["admin"]);
    expect(response.status).toBe(401);
    expect(response.headers.get("www-authenticate")).toBe("Bearer");
    expect(response.headers.get("cache-control")).toContain("no-store");
  });
  it("fails closed without invalidating the client session when the auth service is unavailable", async () => {
    const verify = vi
      .spyOn(adminAuth(), "verifyIdToken")
      .mockRejectedValueOnce(
        Object.assign(new Error("sensitive diagnostic"), { code: "app/network-error" }),
      );
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    try {
      const response = await handle(
        new Request("http://localhost/api/workspace/admin", {
          headers: { authorization: "Bearer test" },
        }),
        ["admin"],
      );
      expect(response.status).toBe(503);
      expect(await response.text()).not.toContain("sensitive diagnostic");
      expect(JSON.stringify(log.mock.calls)).not.toContain("sensitive diagnostic");
    } finally {
      verify.mockRestore();
      log.mockRestore();
    }
  });
  it("rejects cross-origin requests, invalid JSON and oversized streamed bodies", async () => {
    const auth = await token(true);
    const request = (body: string, origin = "http://localhost") =>
      new Request("http://localhost/api/workspace/catalogs", {
        method: "POST",
        headers: {
          authorization: `Bearer ${auth}`,
          "content-type": "application/json",
          origin,
        },
        body,
      });
    expect((await handle(request("{}", "https://evil.test"), ["catalogs"])).status).toBe(403);
    expect((await handle(request("{"), ["catalogs"])).status).toBe(400);
    expect((await handle(request("a".repeat(65537)), ["catalogs"])).status).toBe(413);
  });
});
