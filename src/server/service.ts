import { createHash, randomBytes, randomUUID } from "node:crypto";
import {
  Timestamp,
  FieldValue,
  type CollectionReference,
  type DocumentReference,
  type Firestore,
  type Transaction,
} from "firebase-admin/firestore";
import {
  AppError,
  ballotChanges,
  ballotSchema,
  catalogInputSchema,
  emptyAggregate,
  idSchema,
  normalizeCode,
  validCode,
  requireAdmin,
  sessionInputSchema,
  validateSelection,
  type Actor,
  type Aggregate,
  type Catalog,
  type CatalogSummary,
  type Invitation,
  type Page,
  type SessionPage,
  type Participation,
  type SessionRecord,
  type TeamRecord,
} from "../domain/model";

// Within one process, queue requests for the same counter to avoid a
// shared classroom connection causing dozens of lock upgrades at once.
// Firestore transactions remain authoritative across different processes.
const counterQueues = new Map<string, Promise<void>>();

const hash = (text: string) => createHash("sha256").update(text).digest("hex");
const inviteCode = () => randomBytes(8).toString("hex").toUpperCase();
const safeId = (value: string) => idSchema.parse(value);
const now = () => new Date().toISOString();
type Membership = {
  generation: number;
  teamId: string | null;
  teamNumber: number | null;
};

export class WorkspaceService {
  readonly root: DocumentReference;
  constructor(
    readonly db: Firestore,
    projectId: string,
  ) {
    this.root = db.doc(`artifacts/${safeId(projectId)}/public/data`);
  }
  sessions() {
    return this.root.collection("v2Sessions");
  }
  catalogs() {
    return this.root.collection("v2Catalogs");
  }
  pointer() {
    return this.root.collection("v2Settings").doc("public");
  }
  session(id: string) {
    return this.sessions().doc(safeId(id));
  }
  member(ref: DocumentReference, uid: string, teamId?: string | null) {
    return ref.collection("members").doc(hash(teamId ? `${uid}:team:${teamId}` : uid));
  }
  invite(code: string) {
    return this.root.collection("v2Invites").doc(hash(code));
  }

  async rateLimit(key: string, maximum: number, intervalMs = 60_000) {
    const ref = this.root.collection("v2RateLimits").doc(hash(key));
    const prior = counterQueues.get(ref.path);
    const { promise, resolve } = Promise.withResolvers<void>();
    counterQueues.set(ref.path, promise);
    await prior;
    try {
      await this.db.runTransaction(async (tx) => {
        const snap = await tx.get(ref);
        const old = snap.data();
        const reset = !old || old.resetAt <= Date.now();
        const count = reset ? 0 : old.count;
        if (count >= maximum)
          throw new AppError(
            429,
            "操作が多すぎます。しばらくしてから再試行してください。",
            Math.max(1, Math.ceil((old!.resetAt - Date.now()) / 1000)),
          );
        tx.set(ref, {
          count: count + 1,
          resetAt: reset ? Date.now() + intervalMs : old!.resetAt,
          expiresAt: Timestamp.fromMillis(Date.now() + intervalMs * 2),
        });
      });
    } finally {
      resolve();
      if (counterQueues.get(ref.path) === promise) counterQueues.delete(ref.path);
    }
  }

  private async page(collection: CollectionReference, cursor?: string) {
    const limit = 30;
    let query = collection
      .orderBy("createdAt", "desc")
      .orderBy("__name__", "desc")
      .limit(limit + 1);
    if (cursor !== undefined) {
      const snap = await collection.doc(safeId(cursor)).get();
      if (!snap.exists) throw new AppError(400, "一覧を再読み込みしてください。");
      query = query.startAfter(snap);
    }
    const snap = await query.get();
    return {
      docs: snap.docs.slice(0, limit),
      nextCursor: snap.size > limit ? snap.docs[limit - 1].id : null,
    };
  }

  async listCatalogs(actor: Actor, cursor?: string): Promise<Page<CatalogSummary>> {
    requireAdmin(actor);
    const { docs, nextCursor } = await this.page(this.catalogs(), cursor);
    return {
      entries: docs.map((doc) => {
        const { name, version, createdAt, items, deleting } = doc.data();
        return {
          id: doc.id,
          name,
          version,
          createdAt,
          itemCount: items.length,
          deleting: !!deleting,
        };
      }),
      nextCursor,
    };
  }

  async getCatalog(actor: Actor, id: string): Promise<Catalog> {
    requireAdmin(actor);
    const doc = await this.catalogs().doc(safeId(id)).get();
    if (!doc.exists || doc.data()?.deleting) throw new AppError(404, "教材が見つかりません。");
    const { name, items, version, createdAt } = doc.data()!;
    return { id: doc.id, name, items, version, createdAt };
  }

  async cleanupRateLimits(deadline = Date.now() + 45_000) {
    const cutoff = Timestamp.now();
    let deleted = 0;
    for (let page = 0; page < 20 && Date.now() < deadline; page++) {
      const expired = await this.root
        .collection("v2RateLimits")
        .where("expiresAt", "<=", cutoff)
        .limit(400)
        .get();
      if (expired.empty) return { deleted, hasMore: false };
      deleted += await this.db.runTransaction(async (tx) => {
        const current = await tx.getAll(...expired.docs.map((doc) => doc.ref));
        let count = 0;
        for (const doc of current) {
          // A request may renew a limit after the query. Recheck in the transaction
          // so cleanup never removes a newly active limit.
          if (doc.data()?.expiresAt?.toMillis() <= cutoff.toMillis()) {
            tx.delete(doc.ref);
            count++;
          }
        }
        return count;
      });
    }
    const remaining = await this.root
      .collection("v2RateLimits")
      .where("expiresAt", "<=", cutoff)
      .limit(1)
      .get();
    return { deleted, hasMore: !remaining.empty };
  }

  async saveCatalog(actor: Actor, input: unknown, id?: string) {
    requireAdmin(actor);
    const data = catalogInputSchema.parse(input);
    if (new Set(data.items.map((item) => item.name)).size !== data.items.length)
      throw new AppError(400, "同じ名前の品目があります。名前を変えてください。");
    const ref = id ? this.catalogs().doc(safeId(id)) : this.catalogs().doc();
    await this.db.runTransaction(async (tx) => {
      const snap = await tx.get(ref);
      if (id && !snap.exists) throw new AppError(404, "教材が見つかりません。");
      if (snap.data()?.deleting) throw new AppError(409, "教材を削除中です。");
      const old = snap.data() as Catalog | undefined;
      if (old && data.version !== old.version)
        throw new AppError(409, "教材が別の画面で更新されました。再読み込みしてください。");
      const value = {
        ...data,
        version: (old?.version ?? 0) + 1,
        createdAt: old?.createdAt ?? now(),
      };
      tx.set(ref, value);
      tx.set(ref.collection("versions").doc(String(value.version)), value);
      this.audit(tx, actor, "catalog.save", ref.id);
    });
    return { id: ref.id };
  }

  async deleteCatalog(actor: Actor, id: string) {
    requireAdmin(actor);
    const ref = this.catalogs().doc(safeId(id));
    // Sessions own an immutable snapshot; catalog deletion cannot invalidate history.
    const marked = await this.db.runTransaction(async (tx) => {
      if (!(await tx.get(ref)).exists) return false;
      tx.update(ref, { deleting: true });
      return true;
    });
    if (marked) await this.deleteMarked(actor, ref, "catalog");
  }

  async listSessions(actor: Actor, cursor?: string): Promise<SessionPage> {
    requireAdmin(actor);
    const [{ docs, nextCursor }, pointer] = await Promise.all([
      this.page(this.sessions(), cursor),
      this.pointer().get(),
    ]);
    return {
      // Invitation codes and full catalog snapshots are fetched on demand only.
      sessions: docs.map((doc) => {
        const { name, kind, status, generation, teamCount, createdAt, catalog, legacySource } =
          doc.data() as SessionRecord;
        return {
          id: doc.id,
          name,
          kind,
          status,
          generation,
          teamCount,
          createdAt,
          archived: !!legacySource,
          catalog: { name: catalog.name, version: catalog.version },
        };
      }),
      activeSessionId: pointer.data()?.activeSessionId ?? null,
      nextCursor,
    };
  }

  async createSession(actor: Actor, input: unknown) {
    requireAdmin(actor);
    const data = sessionInputSchema.parse(input);
    const ref = this.sessions().doc();
    const teams: TeamRecord[] =
      data.kind === "lesson"
        ? Array.from({ length: data.teamCount }, (_, i) => ({
            id: randomUUID(),
            teamNumber: i + 1,
            accessCode: inviteCode(),
          }))
        : [];
    const accessCode = data.kind === "workshop" ? inviteCode() : null;
    await this.db.runTransaction(async (tx) => {
      const catalogSnap = await tx.get(this.catalogs().doc(data.itemListId));
      if (!catalogSnap.exists || catalogSnap.data()?.deleting)
        throw new AppError(404, "教材が見つかりません。");
      const catalog = { ...catalogSnap.data(), id: catalogSnap.id } as Catalog;
      if (data.catalogVersion !== undefined && data.catalogVersion !== catalog.version)
        throw new AppError(409, "教材が更新されました。一覧を更新して選び直してください。");
      const codes = teams.map((t) => t.accessCode).concat(accessCode ? [accessCode] : []);
      // Transaction.create also fails on an existing code index. All
      // invites and the session commit together, with no partial registration.
      if (new Set(codes).size !== codes.length)
        throw new AppError(409, "コードを再生成してください。");
      tx.create(ref, {
        name: data.name,
        kind: data.kind,
        itemListId: data.itemListId,
        catalog,
        status: "closed",
        generation: 1,
        teamCount: teams.length,
        createdAt: now(),
        ...(accessCode ? { accessCode } : {}),
      });
      tx.create(ref.collection("aggregates").doc("current"), emptyAggregate());
      for (const team of teams) {
        tx.create(ref.collection("teams").doc(team.id), team);
        tx.create(this.invite(team.accessCode), {
          sessionId: ref.id,
          teamId: team.id,
          teamNumber: team.teamNumber,
          generation: 1,
        });
      }
      if (accessCode)
        tx.create(this.invite(accessCode), {
          sessionId: ref.id,
          teamId: null,
          teamNumber: null,
          generation: 1,
        });
      this.audit(tx, actor, "session.create", ref.id);
    });
    return { id: ref.id };
  }

  private async invitationSession(id: string) {
    const session = (await this.session(id).get()).data() as SessionRecord | undefined;
    if (!session || session.status === "deleting" || session.legacySource)
      throw new AppError(404, "参加コードが見つかりません。");
    return session;
  }

  private async teamRecords(id: string) {
    const snap = await this.session(id).collection("teams").orderBy("teamNumber").limit(50).get();
    return snap.docs.map((d): TeamRecord => ({
      id: d.id,
      teamNumber: d.get("teamNumber"),
      accessCode: d.get("accessCode"),
    }));
  }

  async listTeams(actor: Actor, id: string) {
    requireAdmin(actor);
    const session = await this.invitationSession(id);
    return session.kind === "lesson" ? this.teamRecords(id) : [];
  }

  async invitations(actor: Actor, id: string): Promise<Invitation[]> {
    requireAdmin(actor);
    const session = await this.invitationSession(id);
    if (session.kind === "workshop" && session.accessCode)
      return [{ accessCode: session.accessCode, teamNumber: null }];
    if (session.kind !== "lesson") throw new AppError(409, "公開ワークにコードは不要です。");
    return (await this.teamRecords(id)).map(({ teamNumber, accessCode }) => ({
      teamNumber,
      accessCode,
    }));
  }

  async rotateCodes(actor: Actor, id: string, generation: number) {
    requireAdmin(actor);
    const ref = this.session(id);
    await this.db.runTransaction(async (tx) => {
      const session = (await tx.get(ref)).data() as SessionRecord | undefined;
      if (
        !session ||
        session.status === "deleting" ||
        session.legacySource ||
        session.kind === "public"
      )
        throw new AppError(409, "このセッションではコードを再発行できません。");
      if (generation !== session.generation)
        throw new AppError(409, "コードはすでに変更されています。一覧を更新してください。");
      const next = session.generation + 1;
      const rows =
        session.kind === "lesson"
          ? (await tx.get(ref.collection("teams"))).docs.map((d) => ({
              teamId: d.id,
              teamNumber: d.get("teamNumber"),
              previous: d.get("accessCode"),
            }))
          : [{ teamId: null, teamNumber: null, previous: session.accessCode }];
      if (rows.length !== (session.kind === "lesson" ? session.teamCount : 1) || !rows.length)
        throw new AppError(409, "登録チームを確認してください。");
      for (const { teamId, teamNumber, previous } of rows) {
        const code = inviteCode();
        if (!previous) throw new AppError(409, "参加コードが見つかりません。");
        tx.delete(this.invite(previous));
        tx.create(this.invite(code), { sessionId: id, teamId, teamNumber, generation: next });
        tx.update(teamId ? ref.collection("teams").doc(teamId) : ref, { accessCode: code });
      }
      // Old membership documents immediately lose access. Team document IDs
      // stay stable so rejoining cannot inflate the aggregate.
      tx.update(ref, { generation: next });
      this.audit(tx, actor, "session.rotate", id);
    });
  }

  async setStatus(actor: Actor, id: string, status: "open" | "closed") {
    requireAdmin(actor);
    const ref = this.session(id);
    await this.db.runTransaction(async (tx) => {
      const [snap, pointer] = await Promise.all([tx.get(ref), tx.get(this.pointer())]);
      if (!snap.exists || snap.data()!.status === "deleting")
        throw new AppError(404, "セッションが見つかりません。");
      if (status === "open" && snap.data()!.legacySource)
        throw new AppError(
          409,
          "移行済みの履歴は参照専用です。新しいセッションを作成してください。",
        );
      tx.update(ref, { status });
      if (status === "closed" && pointer.data()?.activeSessionId === id)
        tx.set(this.pointer(), { activeSessionId: null });
      this.audit(tx, actor, `session.${status}`, id);
    });
  }

  async activatePublic(actor: Actor, id: string) {
    requireAdmin(actor);
    const ref = this.session(id);
    await this.db.runTransaction(async (tx) => {
      const snap = await tx.get(ref);
      if (!snap.exists || snap.data()!.kind !== "public" || snap.data()!.status !== "open")
        throw new AppError(409, "受付中の公開セッションを選択してください。");
      tx.set(this.pointer(), { activeSessionId: id });
      this.audit(tx, actor, "session.publish", id);
    });
  }

  async join(actor: Actor, code?: string): Promise<Participation> {
    if (code !== undefined && !validCode(normalizeCode(code)))
      throw new AppError(400, "16桁の参加コードを入力してください。");
    return this.db.runTransaction(async (tx) => {
      let id: string;
      let membership: Membership;
      if (code !== undefined) {
        const invite = (await tx.get(this.invite(normalizeCode(code)))).data();
        if (!invite) throw new AppError(404, "有効な参加コードではありません。");
        id = invite.sessionId;
        membership = {
          generation: invite.generation,
          teamId: invite.teamId,
          teamNumber: invite.teamNumber,
        };
      } else {
        const pointer = (await tx.get(this.pointer())).data();
        if (!pointer?.activeSessionId)
          throw new AppError(404, "現在、公開中のセッションはありません。");
        id = pointer.activeSessionId;
        membership = { generation: 0, teamId: null, teamNumber: null };
      }
      const ref = this.session(id);
      const snap = await tx.get(ref);
      if (!snap.exists) throw new AppError(404, "セッションが見つかりません。");
      const session = { ...snap.data(), id } as SessionRecord;
      if (
        session.status !== "open" ||
        (code === undefined && session.kind !== "public") ||
        (code !== undefined && session.generation !== membership.generation)
      )
        throw new AppError(409, "このセッションは受付を終了しました。");
      if (code !== undefined) {
        const normalized = normalizeCode(code);
        const team =
          membership.teamId && session.kind === "lesson"
            ? (await tx.get(ref.collection("teams").doc(safeId(membership.teamId)))).data()
            : undefined;
        const matches =
          session.kind === "workshop"
            ? membership.teamId === null && session.accessCode === normalized
            : session.kind === "lesson" &&
              team?.accessCode === normalized &&
              team?.teamNumber === membership.teamNumber;
        if (!matches) throw new AppError(404, "有効な参加コードではありません。");
      }
      membership.generation = session.generation;
      tx.set(this.member(ref, actor.uid), membership);
      if (membership.teamId) tx.set(this.member(ref, actor.uid, membership.teamId), membership);
      return this.participation(session, membership);
    });
  }

  private participation(session: SessionRecord, membership?: Membership): Participation {
    // Explicit projection: never return invitation codes, ownership, or raw answers.
    const { id, name, kind, status, generation, catalog } = session;
    return {
      session: {
        id,
        name,
        kind,
        status,
        generation,
        catalog: {
          id: catalog.id,
          name: catalog.name,
          version: catalog.version,
          createdAt: catalog.createdAt,
          items: catalog.items.map(({ id, name, icon, description, category }) => ({
            id,
            name,
            icon,
            description,
            category,
          })),
        },
      },
      ...(membership?.teamId
        ? {
            team: { id: membership.teamId, teamNumber: membership.teamNumber! },
          }
        : {}),
    };
  }

  async results(actor: Actor, id: string) {
    const ref = this.session(id);
    return this.db.runTransaction(
      async (tx) => {
        const member = actor.admin ? null : (await tx.get(this.member(ref, actor.uid))).data();
        if (!actor.admin && !member) throw new AppError(403, "このセッションに参加してください。");
        const snap = await tx.get(ref);
        if (!snap.exists || snap.data()!.status === "deleting")
          throw new AppError(404, "セッションが見つかりません。");
        const session = { ...snap.data(), id } as SessionRecord;
        if (!actor.admin && member?.generation !== session.generation)
          throw new AppError(403, "最新の参加コードで参加し直してください。");
        const aggregate = (await tx.get(ref.collection("aggregates").doc("current"))).data() as
          Aggregate | undefined;
        if (!aggregate) throw new Error("Missing aggregate");
        // An open public session stops accepting ballots as soon as a new
        // one is published. The same condition is enforced when submitting.
        if (
          session.kind === "public" &&
          session.status === "open" &&
          (await tx.get(this.pointer())).get("activeSessionId") !== id
        )
          session.status = "closed";
        const { submittedCount, updatedAt } = aggregate;
        const counts = Object.fromEntries(
          session.catalog.items
            .filter((item) => Object.hasOwn(aggregate.counts, item.id))
            .map((item) => [item.id, aggregate.counts[item.id]]),
        );
        return {
          session: this.participation(session).session,
          aggregate: { submittedCount, counts, updatedAt },
        };
      },
      { readOnly: true },
    );
  }

  async submit(actor: Actor, id: string, input: unknown) {
    const data = ballotSchema.parse(input);
    const ref = this.session(id);
    return this.db.runTransaction(async (tx) => {
      const [snap, memberSnap, pointer] = await Promise.all([
        tx.get(ref),
        tx.get(this.member(ref, actor.uid, data.teamId)),
        tx.get(this.pointer()),
      ]);
      if (!snap.exists) throw new AppError(404, "セッションが見つかりません。");
      const session = { ...snap.data(), id } as SessionRecord;
      const member = memberSnap.data() as Membership | undefined;
      if (
        !member ||
        member.generation !== session.generation ||
        data.generation !== session.generation ||
        member.teamId !== data.teamId
      )
        throw new AppError(403, "参加情報が無効です。もう一度参加してください。");
      validateSelection(session.catalog.items, data.selectedItemIds);
      const receiptRef = ref
        .collection("receipts")
        .doc(
          hash(`${actor.uid}:${data.teamId ?? "individual"}:${data.generation}:${data.requestId}`),
        );
      // A retry must match the original ordered payload. Scope the digest to
      // this session and request so receipts don't retain a second ballot
      // (including superseded team choices) or link identical selections.
      const selectionDigest = hash(JSON.stringify([id, data.requestId, data.selectedItemIds]));
      const receipt = (await tx.get(receiptRef)).data();
      if (receipt) {
        // Older releases stored the array. Keep their retries idempotent.
        const matches = Object.hasOwn(receipt, "selectionDigest")
          ? receipt.selectionDigest === selectionDigest
          : JSON.stringify(receipt.selectedItemIds) === JSON.stringify(data.selectedItemIds);
        if (!matches) throw new AppError(409, "送信済みの回答内容と異なります。");
        return { submitted: true, replayed: true };
      }
      if (
        session.status !== "open" ||
        (session.kind === "public" && pointer.data()?.activeSessionId !== id)
      )
        throw new AppError(409, "このセッションは受付を終了しました。");
      if (session.kind === "lesson" && !member.teamId)
        throw new AppError(403, "チームへの参加が必要です。");
      const answerRef = ref.collection("answers").doc(member.teamId ?? receiptRef.id);
      const aggregateRef = ref.collection("aggregates").doc("current");
      // Individuals append a new ballot. Only team answers can be replaced.
      const previous = member.teamId ? (await tx.get(answerRef)).data() : undefined;
      const before = previous ? (previous.selectedItemIds as string[]) : null;
      // Increment just the changed fields. Reading and rewriting the whole
      // aggregate here would make concurrent submissions invalidate each other.
      const changes: Record<string, FieldValue | string> = { updatedAt: now() };
      if (!previous) changes.submittedCount = FieldValue.increment(1);
      for (const [itemId, change] of ballotChanges(before, data.selectedItemIds)) {
        if (change) changes["counts." + safeId(itemId)] = FieldValue.increment(change);
      }
      const value = {
        selectedItemIds: data.selectedItemIds,
        teamId: member.teamId,
        generation: session.generation,
        submittedAt: now(),
      };
      if (previous) tx.set(answerRef, value);
      else tx.create(answerRef, value);
      tx.update(aggregateRef, changes);
      tx.create(receiptRef, { selectionDigest, submittedAt: value.submittedAt });
      return { submitted: true, replayed: false };
    });
  }

  async deleteSession(actor: Actor, id: string) {
    requireAdmin(actor);
    const ref = this.session(id);
    // Persist a tombstone first. Retries can resume recursive deletion, and joins/submits
    // racing with deletion conflict on the parent transaction and observe the tombstone.
    const marked = await this.db.runTransaction(async (tx) => {
      const [snap, pointer] = await Promise.all([tx.get(ref), tx.get(this.pointer())]);
      if (snap.exists) tx.update(ref, { status: "deleting" });
      if (pointer.data()?.activeSessionId === id) tx.set(this.pointer(), { activeSessionId: null });
      return snap.exists;
    });
    if (!marked) return;
    const invites = await this.root.collection("v2Invites").where("sessionId", "==", id).get();
    // A session has at most 50 invitations. Batch commit propagates failures
    // and leaves the parent tombstone available for a safe retry.
    if (!invites.empty) {
      const batch = this.db.batch();
      for (const invite of invites.docs) batch.delete(invite.ref);
      await batch.commit();
    }
    await this.deleteMarked(actor, ref, "session");
  }

  private async deleteMarked(actor: Actor, ref: DocumentReference, kind: "session" | "catalog") {
    // recursiveDelete(document) deletes the parent even on a partial failure.
    // Keep the marker and the retry action until all children are gone.
    for (const collection of await ref.listCollections()) {
      await this.db.recursiveDelete(collection);
    }
    await this.db.runTransaction(async (tx) => {
      const snap = await tx.get(ref);
      if (!snap.exists) return;
      const marked =
        kind === "session" ? snap.get("status") === "deleting" : snap.get("deleting") === true;
      if (!marked) throw new AppError(409, "削除対象が変更されました。一覧を更新してください。");
      tx.delete(ref);
      this.audit(tx, actor, kind + ".delete", ref.id);
    });
  }

  private audit(tx: Transaction, actor: Actor, action: string, target: string) {
    tx.create(this.root.collection("v2Audit").doc(), {
      actorUid: actor.uid,
      action,
      target,
      at: now(),
    });
  }
}
