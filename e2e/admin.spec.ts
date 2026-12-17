import type { Page } from "@playwright/test";
import { accessible, button, choose, expect, fits, login, session, submit, test } from "./helpers";

async function act(page: Page, row: string, operation: string, confirm = operation) {
  await button(session(page, row), operation).click();
  const dialog = page.getByRole("dialog");
  await button(dialog, confirm).click();
  await expect(dialog).toHaveCount(0);
  await expect(page.locator(".directory")).toHaveAttribute("aria-busy", "false");
}

async function create(page: Page, name: string, kind: string) {
  await button(page, "新しいセッション").click();
  await page.getByLabel("セッション名", { exact: true }).fill(name);
  await button(page, kind).click();
  if (kind === "授業") await page.getByRole("spinbutton").fill("2");
  await page.getByLabel("使用する教材").selectOption({ label: "基本セット v1（40品目）" });
  await accessible(page);
  await button(page, "作成する").click();
  await expect(session(page, name)).toContainText("受付終了");
  await act(page, name, "受付を開始");
  await expect(session(page, name)).toContainText(kind === "公開" ? "公開待ち" : "受付中");
}

async function join(page: Page, code: string) {
  await page.goto("/join");
  await page.getByLabel("参加コード").fill(code);
  await button(page, "参加する").click();
}

test("keeps the admin session in its own tab and hides all codes until requested", async ({
  page,
  context,
}) => {
  await page.goto("/admin/login");
  await accessible(page);
  const password = page.getByLabel("パスワード", { exact: true });
  await page.getByLabel("メールアドレス").fill("unknown@example.test");
  await password.fill("incorrect");
  await button(page, "パスワードを表示").click();
  await expect(password).toHaveAttribute("type", "text");
  await button(page, "ログイン").click();
  await expect(page.getByRole("alert").filter({ hasText: "ログインできません" })).toBeVisible();
  await expect(password).toHaveValue("");
  await expect(password).toHaveAttribute("type", "password");

  const summary = page.waitForResponse((r) => r.url().endsWith("/api/workspace/sessions"));
  await login(page);
  expect(await (await summary).text()).not.toMatch(/"accessCode"|"items"|"ownerUid"/);
  await expect(page.locator("code")).toHaveCount(0);
  await accessible(page);
  const otherTab = await context.newPage();
  await otherTab.goto("/admin");
  await expect(otherTab).toHaveURL(/\/admin\/login$/);
  await otherTab.close();
  await page.bringToFront();

  for (const width of [320, 390, 768, 1024, 1280, 1440]) {
    await page.setViewportSize({ width, height: 840 });
    await fits(page);
  }
  await page.getByRole("combobox", { name: "受付状態" }).selectOption("active");
  await expect(page.locator(".directory-row")).toHaveCount(1);
  await expect(page.locator(".active-flag")).toBeVisible();
  await page.getByRole("combobox", { name: "受付状態" }).selectOption("");
  await page.getByRole("searchbox").fill("１年ａ組");
  await expect(page.locator(".directory-row")).toHaveCount(1);
  await button(page, "参加コード").click();
  await expect(page.locator("code")).toHaveCount(5);
  await accessible(page);
  await page.emulateMedia({ media: "print" });
  await expect(page.locator(".invites")).toBeHidden();
  await page.emulateMedia({ media: "screen" });
  await expect(page.locator(".invites")).toBeVisible();
  await button(page, "コードを再発行").click();
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog")).toHaveCount(1);
  await button(page, "完了").click();
  await expect(page.locator("code")).toHaveCount(0);
  await page.getByRole("link", { name: "公開ワーク" }).click();
  await expect(page.locator(".tile").first()).toBeVisible();
  await page.getByRole("link", { name: "管理者" }).click();
  await expect(page.locator(".directory")).toBeVisible();
  await button(page, "ログアウト").click();
  await expect(page).toHaveURL(/\/admin\/login$/);
  await page.goBack();
  await expect(page.locator(".tile").first()).toBeVisible();
  await page.goBack();
  await expect(page).toHaveURL(/\/admin\/login$/);
  await expect(page.locator(".directory, code")).toHaveCount(0);
  await page.goto("/admin");
  await expect(page).toHaveURL(/\/admin\/login$/);
});

test("edits, reorders, duplicates and deletes materials while protecting unsaved work", async ({
  page,
}) => {
  const name = "防災の授業 " + Date.now();
  await login(page);
  await button(page, "教材").click();
  await expect(page.locator(".catalog-directory")).toBeVisible();
  await button(page, "新しい教材").click();
  await page.getByLabel("教材名", { exact: true }).fill(name);
  await button(page, "基本セットを使う（40品目）").click();
  await expect(page.locator(".editor-items li")).toHaveCount(40);
  await accessible(page);
  const editWater = page.getByRole("button", { name: /飲料水.*を編集/ });
  await editWater.click();
  await page.setViewportSize({ width: 320, height: 675 });
  await accessible(page);
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog")).toHaveCount(1);
  await expect(page.getByLabel("教材名", { exact: true })).toHaveValue(name);
  await button(page, "飲料水を下へ").click();
  await expect(page.locator(".editor-items li").nth(1)).toContainText("飲料水");
  await button(page, "飲料水を削除").click();
  await button(page, "元に戻す").click();
  await expect(page.locator(".editor-items li")).toHaveCount(40);

  const filter = page.getByRole("searchbox", { name: "教材内の品目を検索" });
  await filter.fill("よびのかぎ");
  await filter.press("Enter");
  await expect(page.locator(".editor-items li")).toHaveCount(1);
  await expect(page.locator(".editor-items li")).toContainText("40番目");
  await expect(button(page, "予備の鍵を上へ")).toHaveCount(0);
  await filter.press("Escape");
  await expect(filter).toHaveValue("");
  await filter.fill("でてこない品目");
  await expect(page.getByText(/見つかりません。検索する/)).toBeVisible();
  await button(page, "品目の検索をクリア").click();
  await expect(filter).toBeFocused();
  await filter.fill("予備の鍵");
  await page.locator(".item-edit").click();
  const position = page.getByRole("spinbutton", { name: /表示順/ });
  await expect(position).toHaveValue("40");
  await position.fill("41");
  await button(page, "変更を反映").click();
  await expect(position).toBeVisible();
  await position.fill("1");
  await page.keyboard.press("Escape");
  const discard = page.getByRole("dialog", { name: "変更を破棄しますか？" });
  await expect(discard).toBeVisible();
  await fits(page);
  await button(discard, "編集に戻る").click();
  await expect(position).toHaveValue("1");
  await button(page, "変更を反映").click();
  await expect(filter).toHaveValue("");
  await expect(page.locator(".item-edit").first()).toContainText("予備の鍵");
  await expect(page.locator(".item-edit").first()).toBeFocused();
  await expect(page.locator(".editor-items li")).toHaveCount(40);

  await button(page, "品目を追加").click();
  await page.getByLabel("品目名").fill("飲料水");
  await expect(button(page, "追加する")).toBeDisabled();
  await page.getByLabel("品目名").fill("りんご");
  await page.getByLabel("カテゴリー").fill("おやつ");
  await page.getByLabel("参加者に見せる説明").fill("家族で分けて食べよう。");
  await page.getByText("イラストを選ぶ", { exact: true }).click();
  await button(page, "りんご").click();
  await fits(page);
  await button(page, "追加する").click();
  await page.keyboard.press("Escape");
  await expect(page.getByText("変更を破棄しますか？")).toBeVisible();
  await button(page, "キャンセル").click();
  await button(page, "教材を保存").click();
  const row = session(page, name);
  await expect(row).toContainText("41品目");
  await button(row, "編集").click();
  await expect(page.locator(".item-edit").first()).toContainText("予備の鍵");
  await page.getByRole("button", { name: /りんご.*を編集/ }).click();
  await expect(page.getByLabel("参加者に見せる説明")).toHaveValue("家族で分けて食べよう。");
  await page.getByLabel("品目名").fill("くだもの");
  await button(page, "変更を反映").click();
  await button(page, "教材を保存").click();
  await expect(row).toContainText("v2");
  await button(row, "複製").click();
  await expect(page.getByLabel("教材名", { exact: true })).toHaveValue(name + "（コピー）");
  await button(page, "教材を保存").click();
  await expect(session(page, name + "（コピー）")).toContainText("v1");
  for (const label of [name, name + "（コピー）"]) {
    await act(page, label, label + "を削除", "削除する");
    await expect(session(page, label)).toHaveCount(0);
  }
});

test("lesson codes accept full-width characters, replace team ballots and expire on rotation", async ({
  page,
}) => {
  const name = "チーム防災 " + Date.now();
  await login(page);
  await create(page, name, "授業");
  const row = session(page, name);
  await button(row, "参加コード").click();
  const first = page.locator("code").first();
  const oldCode = await first.innerText();
  const fullWidth = oldCode
    .toLowerCase()
    .replace(/[\da-f]/g, (c) => String.fromCharCode(c.charCodeAt(0) + 0xfee0));
  await join(page, fullWidth);
  await expect(page.locator(".work-identity")).toContainText("チーム 1");
  await choose(page, "軍手");
  await button(page, "別のコードで参加").click();
  await button(page, "キャンセル").click();
  await expect(button(page, "軍手")).toHaveAttribute("aria-pressed", "true");
  await button(page, "別のコードで参加").click();
  await button(page, "コード入力に戻る").click();
  await expect(page.getByLabel("参加コード")).toHaveValue("");
  await page.getByLabel("参加コード").fill(oldCode);
  await button(page, "参加する").click();
  await expect(button(page, "軍手")).toHaveAttribute("aria-pressed", "false");
  await choose(page, "飲料水");
  await submit(page);
  await expect(page.locator(".total-count strong")).toHaveText("1");
  await button(page, "チームの回答を見直す").click();
  await expect(button(page, "飲料水")).toHaveAttribute("aria-pressed", "true");
  await button(page, "飲料水").click();
  await choose(page, "非常食");
  await submit(page);
  await expect(page.locator(".total-count strong")).toHaveText("1");
  await expect(page.locator(".rankings tbody tr").first()).toContainText("非常食");
  await button(page, "別のコードで参加").click();
  await expect(page.getByRole("heading", { name: "コードで参加" })).toBeFocused();
  await page.goto("/admin");
  await button(row, "参加コード").click();
  await button(page, "コードを再発行").click();
  await button(page, "再発行する").click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await button(row, "参加コード").click();
  const fresh = await first.innerText();
  expect(fresh !== oldCode).toBeTruthy();
  await join(page, oldCode);
  await expect(
    page.getByRole("alert").filter({ hasText: "有効な参加コードではありません" }),
  ).toBeVisible();
  await join(page, fresh);
  await choose(page, "救急セット");
  await submit(page);
  await expect(page.locator(".total-count strong")).toHaveText("1");
  await page.goto("/admin");
  await act(page, name, "受付を終了");
  await button(row, "集計結果").click();
  await expect(page.getByRole("heading", { name: "集計結果" })).toBeVisible();
  await expect(page.locator(".total-count strong")).toHaveText("1");
  await button(page, "一覧に戻る").click();
  await expect(button(row, "集計結果")).toBeFocused();
  await act(page, name, name + "を削除", "削除する");
  await expect(row).toHaveCount(0);
});

test("allows distinct workshop responses on a shared device and retains counts on close", async ({
  page,
}) => {
  const name = "共用端末 " + Date.now();
  await login(page);
  await create(page, name, "コード式");
  await button(session(page, name), "参加コード").click();
  const code = await page.locator("code").innerText();
  await join(page, code);
  await choose(page, "携帯ラジオ");
  await submit(page);
  await expect(page.locator(".total-count strong")).toHaveText("1");
  await button(page, "次の人が回答する").click();
  await expect(button(page, "携帯ラジオ")).toHaveAttribute("aria-pressed", "false");
  await choose(page, "ヘルメット");
  await submit(page);
  await expect(page.locator(".total-count strong")).toHaveText("2");
  await expect(page.locator(".rankings tbody tr").first()).toContainText("50.0%");
  await page.goto("/admin");
  await act(page, name, "受付を終了");
  await join(page, code);
  await expect(page.getByRole("alert").filter({ hasText: "受付を終了" })).toBeVisible();
  await page.goto("/admin");
  await button(session(page, name), "集計結果").click();
  await expect(page.locator(".total-count strong")).toHaveText("2");
  await button(page, "一覧に戻る").click();
  await act(page, name, name + "を削除", "削除する");
});

test("publishes one public session and offers a private printable exercise when attendance closes", async ({
  page,
}) => {
  const name = "公開体験 " + Date.now();
  await login(page);
  await create(page, name, "公開");
  await act(page, name, "トップに公開");
  await expect(page.locator(".active-flag")).toHaveCount(1);
  await page.goto("/");
  await expect(page.locator(".work-identity")).toContainText(name);
  await page.goto("/admin");
  await act(page, name, "受付を終了");
  let posted = false;
  page.on("request", (req) => {
    if (req.url().includes("/submit/")) posted = true;
  });
  await page.goto("/");
  await expect(page.locator(".work-identity")).toContainText("ひとりで練習");
  await choose(page, "飲料水");
  await page.locator(".review-btn").click();
  await button(page, "リストを作る").click();
  await expect(page.getByRole("heading", { name: "マイバッグの中身" })).toBeVisible();
  await accessible(page);
  await page.emulateMedia({ media: "print" });
  await expect(page.getByRole("heading", { name: "飲料水" })).toBeVisible();
  await expect(page.getByText(/確認日/)).toBeVisible();
  await expect(page.getByText("ほかに必要なもの・メモ")).toBeVisible();
  await expect(button(page, "リストを印刷")).not.toBeVisible();
  await page.emulateMedia({ media: "screen" });
  await expect(page.getByText("ほかに必要なもの・メモ")).toBeHidden();
  await button(page, "中身を見直す").click();
  await expect(button(page, "飲料水")).toHaveAttribute("aria-pressed", "true");
  expect(posted).toBe(false);
  await page.goto("/admin");
  await act(page, "防災ワークショップ", "トップに公開");
  await act(page, name, name + "を削除", "削除する");
});

test("preserves a session draft when another administrator updates the chosen catalog", async ({
  page,
  context,
}) => {
  const name = "合同授業 " + Date.now();
  const title = "共有教材 " + Date.now();
  const editor = await context.newPage();
  await login(editor);
  await button(editor, "教材").click();
  await button(editor, "新しい教材").click();
  await editor.getByLabel("教材名", { exact: true }).fill(title);
  await button(editor, "基本セットを使う（40品目）").click();
  await button(editor, "教材を保存").click();
  const row = session(editor, title);
  await expect(row).toContainText("v1");

  await page.bringToFront();
  await page.setViewportSize({ width: 360, height: 568 });
  await login(page);
  await button(page, "新しいセッション").click();
  const field = page.getByLabel("セッション名", { exact: true });
  const catalog = page.getByLabel("使用する教材");
  await field.fill(name);
  await button(page, "授業").click();
  await page.getByRole("spinbutton").fill("12");
  await catalog.selectOption({ label: title + " v1（40品目）" });

  await editor.bringToFront();
  await button(row, "編集").click();
  await button(editor, "飲料水を下へ").click();
  await button(editor, "教材を保存").click();
  await expect(row).toContainText("v2");
  await editor.close();
  await page.bringToFront();

  const createButton = button(page, "作成する");
  await createButton.click();
  const message = page.getByRole("dialog").getByRole("alert");
  await expect(message).toContainText("教材の状態が変わりました");
  await expect(message).toBeInViewport({ ratio: 0.95 });
  await expect(createButton).toBeDisabled();
  await expect(field).toHaveValue(name);
  await expect(page.getByRole("spinbutton")).toHaveValue("12");
  await expect(catalog).toHaveValue("");
  await accessible(page);
  await catalog.selectOption({ label: title + " v2（40品目）" });
  await createButton.click();
  await expect(session(page, name)).toContainText("12チーム");
  await expect(session(page, name)).toContainText(title + " v2");
  await act(page, name, name + "を削除", "削除する");
  await button(page, "教材").click();
  await act(page, title, title + "を削除", "削除する");
});
