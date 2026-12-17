import { initializeApp } from "firebase-admin/app";
import { getAuth } from "firebase-admin/auth";
import { getFirestore } from "firebase-admin/firestore";
import { WorkspaceService } from "../src/server/service";
import { assertLocal, localProject } from "../src/server/config.ts";
import { basicItems } from "../src/domain/catalog";

assertLocal(process.env);
const app = initializeApp({ projectId: localProject });
const db = getFirestore(app);
const auth = getAuth(app);
const email = "qa-admin@example.test";
try {
  const user = await auth.getUserByEmail(email).catch((error) => {
    if (error.code !== "auth/user-not-found") throw error;
    return auth.createUser({ email, password: "local-only-test-password" });
  });
  await auth.setCustomUserClaims(user.uid, { admin: true });
  const actor = { uid: user.uid, admin: true };
  const service = new WorkspaceService(db, localProject);
  const list = await service.saveCatalog(actor, { name: "基本セット", items: basicItems });
  for (const [kind, name, open] of [
    ["public", "夏の防災体験", false],
    ["workshop", "親子で考える防災", false],
    ["lesson", "1年A組 防災授業", true],
    ["public", "防災ワークショップ", true],
  ] as const) {
    const { id } = await service.createSession(actor, {
      name,
      kind,
      itemListId: list.id,
      teamCount: 5,
    });
    if (!open) continue;
    await service.setStatus(actor, id, "open");
    if (kind === "public") await service.activatePublic(actor, id);
  }
  console.log("ローカル用の教材・セッションを作成しました。参加コードは管理画面で確認できます。");
} finally {
  await db.terminate();
}
