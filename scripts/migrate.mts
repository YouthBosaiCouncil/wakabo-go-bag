import { createHash } from "node:crypto";
import { parseArgs } from "node:util";
import { initializeApp, cert, applicationDefault } from "firebase-admin/app";
import { getFirestore } from "firebase-admin/firestore";
import { assertLocal, isProjectId, localProject } from "../src/server/config.ts";
import { convertLegacy, legacyCatalogId } from "../src/server/legacy";
import { sessionInputSchema } from "../src/domain/model";
import { OperatorError, readRuntime, writePrivate } from "./private-files.mts";

async function migrate() {
  const { values, tokens } = parseArgs({
    tokens: true,
    options: {
      project: { type: "string" },
      apply: { type: "boolean" },
      "continue-public": { type: "boolean" },
    },
  });
  const { project: projectId, apply, "continue-public": continuePublic } = values;
  const flags = tokens.filter((token) => token.kind === "option").map((token) => token.name);
  if (
    !isProjectId(projectId) ||
    new Set(flags).size !== flags.length ||
    (process.env.FIREBASE_PROJECT_ID && process.env.FIREBASE_PROJECT_ID !== projectId) ||
    (process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID &&
      process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID !== projectId) ||
    process.env.VERCEL ||
    process.env.VERCEL_ENV ||
    process.env.NODE_TLS_REJECT_UNAUTHORIZED === "0"
  )
    throw new OperatorError("Use an explicit, matching --project=ID in a trusted local shell.");

  const emulated = process.env.FIRESTORE_EMULATOR_HOST;
  if (
    emulated ||
    process.env.FIREBASE_AUTH_EMULATOR_HOST ||
    projectId.startsWith("demo-") ||
    process.env.NEXT_PUBLIC_USE_EMULATORS === "true" ||
    process.env.ALLOW_LOCAL_EMULATORS === "true"
  ) {
    assertLocal(process.env);
    if (projectId !== localProject) throw new OperatorError("Invalid emulator target.");
  }
  const credential = emulated
    ? undefined
    : process.env.GOOGLE_APPLICATION_CREDENTIALS
      ? applicationDefault()
      : cert(await readRuntime(projectId));
  const app = initializeApp({ projectId, ...(credential ? { credential } : {}) });
  const db = getFirestore(app);
  try {
    const root = db.doc(`artifacts/${projectId}/public/data`);
    const catalogs = await root.collection("itemLists").get();
    const legacyLists = new Map(catalogs.docs.map((d) => [d.id, d.data()]));
    const catalogPlans = [];
    for (const source of catalogs.docs) {
      const id = legacyCatalogId(source.id);
      const previous = "legacy-" + source.id;
      if (
        id !== previous &&
        Buffer.byteLength(previous) <= 1500 &&
        (await root.collection("v2Catalogs").doc(previous).get()).exists
      )
        throw new OperatorError(
          "A previously imported catalog has an incompatible ID. Review the old import before proceeding.",
        );
      if ((await root.collection("v2Catalogs").doc(id).get()).exists) continue;
      const list = source.data();
      if (typeof list.name !== "string" || !Array.isArray(list.items))
        throw new Error(`Invalid legacy catalog ${id}; no changes made.`);
      const converted = convertLegacy({ name: list.name, items: list.items }, [], false);
      catalogPlans.push({
        id,
        value: {
          ...converted.catalog,
          createdAt: list.createdAt?.toDate?.().toISOString() ?? new Date().toISOString(),
        },
      });
    }
    const plans = [];
    let activePublicSources = 0;
    const sourceArchive: unknown[] = [];
    for (const collection of ["PublicSessions", "trainingSessions"]) {
      for (const doc of (await root.collection(collection).get()).docs) {
        const source = doc.data();
        const continuation =
          continuePublic && collection === "PublicSessions" && source.isActive === true;
        if (continuation) activePublicSources++;
        const id = `legacy-${createHash("sha256").update(`${collection}/${doc.id}`).digest("hex").slice(0, 24)}`;
        if ((await root.collection("v2Sessions").doc(id).get()).exists) continue;
        const list = legacyLists.get(source.itemListId);
        if (!list || typeof list.name !== "string" || !Array.isArray(list.items))
          throw new Error(`Missing legacy catalog for ${id}; no changes made.`);
        const lesson = collection === "trainingSessions" && source.type === "lesson";
        const subcollection = lesson ? "teams" : "participants";
        const entries = (await doc.ref.collection(subcollection).get()).docs.map((d) => ({
          id: d.id,
          data: d.data(),
        }));
        const converted = convertLegacy({ name: list.name, items: list.items }, entries, lesson);
        const createdAt = source.createdAt?.toDate?.().toISOString() ?? new Date().toISOString();
        const session = {
          name: sessionInputSchema.shape.name.parse(source.name || "移行済みセッション"),
          kind: collection === "PublicSessions" ? "public" : lesson ? "lesson" : "workshop",
          status: continuation ? "open" : "closed",
          generation: 1,
          itemListId: legacyCatalogId(source.itemListId),
          catalog: {
            ...converted.catalog,
            id: legacyCatalogId(source.itemListId),
            createdAt,
          },
          teamCount: lesson ? entries.length : 0,
          createdAt,
          ...(continuation ? { importedFrom: id } : { legacySource: id }),
        };
        plans.push({
          id,
          session,
          continuation,
          ...converted,
        });
        sourceArchive.push({ path: doc.ref.path, source, list, entries });
      }
    }
    const publicRef = root.collection("v2Settings").doc("public");
    if (plans.some((plan) => plan.continuation) && (await publicRef.get()).get("activeSessionId"))
      throw new OperatorError("An active v2 session already exists. No changes made.");
    if (activePublicSources > 1)
      throw new OperatorError(
        "Multiple active public sessions; choose one in the old system before migration. No changes made.",
      );
    console.log(
      JSON.stringify({
        projectId,
        mode: apply ? "apply" : "dry-run",
        sessions: plans.length,
        catalogs: catalogPlans.length,
        continuedPublicSessions: plans.filter((plan) => plan.continuation).length,
        answers: plans.reduce((sum, plan) => sum + plan.answers.length, 0),
        warnings: plans.flatMap((plan) => plan.warnings),
      }),
    );
    if (apply && (plans.length || catalogPlans.length)) {
      await writePrivate(`migration-${projectId}-${Date.now()}.json`, async () =>
        JSON.stringify({
          catalogs: catalogs.docs.map((doc) => ({ id: doc.id, data: doc.data() })),
          sessions: sourceArchive,
        }),
      );
      for (const plan of catalogPlans) {
        const ref = root.collection("v2Catalogs").doc(plan.id);
        await db.runTransaction(async (tx) => {
          if ((await tx.get(ref)).exists) return;
          tx.create(ref, plan.value);
          tx.create(ref.collection("versions").doc("1"), plan.value);
        });
      }
      for (const plan of plans) {
        const ref = root.collection("v2Sessions").doc(plan.id);
        // A second operator may have completed the import after this process
        // planned it. Do not overwrite answers under an existing session.
        for (let i = 0; i < plan.answers.length; i += 400) {
          await db.runTransaction(async (tx) => {
            if ((await tx.get(ref)).exists) return;
            for (const answer of plan.answers.slice(i, i + 400)) {
              tx.set(ref.collection("answers").doc(answer.id), {
                ...answer,
                generation: 1,
                submittedAt: plan.session.createdAt,
              });
            }
          });
        }
        await db.runTransaction(async (tx) => {
          if ((await tx.get(ref)).exists) return;
          if (plan.continuation && (await tx.get(publicRef)).get("activeSessionId")) {
            throw new OperatorError(
              "The public session changed during migration. Check the target before retrying.",
            );
          }
          tx.create(ref, plan.session);
          tx.create(ref.collection("aggregates").doc("current"), plan.aggregate);
          if (plan.continuation)
            tx.set(publicRef, {
              activeSessionId: ref.id,
            });
          tx.create(root.collection("v2Audit").doc(), {
            actorUid: "migration-operator",
            action: "legacy.import",
            target: ref.id,
            at: new Date().toISOString(),
          });
        });
      }
    }
  } finally {
    await db.terminate();
  }
}

migrate().catch((error) => {
  // Firestore and credential parsing errors can contain source data.
  console.error(
    error instanceof OperatorError
      ? error.message
      : "Migration stopped. Verify project settings, permissions, input data and any partial writes before retrying.",
  );
  process.exitCode = 1;
});
