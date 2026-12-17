import { readFile } from "node:fs/promises";
import type { Route } from "@playwright/test";
import { accessible, button, choose, expect, fits, submit, test } from "./helpers";

test("serves a fresh nonce and rejects unauthenticated API access", async ({ request }) => {
  const first = await request.get("/", { headers: { "x-nonce": "client-selected" } });
  const second = await request.get("/");
  const headers = first.headers();
  const csp = headers["content-security-policy"];
  expect(csp).toContain("frame-ancestors 'none'");
  expect(csp).toContain("'strict-dynamic'");
  expect(csp).not.toMatch(/unsafe-inline|unsafe-eval|client-selected/);
  expect(second.headers()["content-security-policy"]).not.toBe(csp);
  const nonce = csp.match(/'nonce-([^']+)'/)?.[1];
  expect(nonce).toBeTruthy();
  expect(await first.text()).toContain('nonce="' + nonce + '"');
  expect(headers["cache-control"]).toContain("no-store");
  expect(headers["referrer-policy"]).toBe("strict-origin");
  expect(headers["x-powered-by"]).toBeUndefined();
  const admin = await request.get("/api/workspace/sessions");
  expect(admin.status()).toBe(401);
  expect(admin.headers()["cache-control"]).toContain("no-store");
  expect(admin.headers()["www-authenticate"]).toBe("Bearer");
  const otherSite = await request.post("/api/workspace/join", {
    data: {},
    headers: { Origin: "https://other.example" },
  });
  expect(otherSite.status()).toBe(403);
  expect((await request.get("/api/maintenance")).status()).toBe(503);
});

test("selects by category, search, details and keyboard, then compares and downloads results", async ({
  page,
}) => {
  await page.goto("/");
  await expect(button(page, "飲料水")).toBeEnabled();
  await expect(page.locator(".tile")).toHaveCount(40);
  await expect(page.locator(".review-btn")).toBeDisabled();
  await accessible(page);
  const first = button(page, "飲料水");
  await first.focus();
  await page.keyboard.press("ArrowRight");
  await expect(button(page, "非常食")).toBeFocused();
  await page.keyboard.press("ArrowDown");
  await expect(button(page, "ヘルメット")).toBeFocused();
  await page.keyboard.press("End");
  await expect(button(page, "予備の鍵")).toBeFocused();
  await expect(page.locator(".tile:last-child img")).toBeVisible();
  await page.keyboard.press("Home");
  await expect(first).toBeFocused();
  for (const [width, below] of [
    [1024, "懐中電灯"],
    [390, "救急セット"],
  ] as const) {
    await page.setViewportSize({ width, height: 844 });
    await page.keyboard.press("ArrowDown");
    await expect(button(page, below)).toBeFocused();
    await page.keyboard.press("ArrowUp");
    await expect(first).toBeFocused();
  }
  await page.setViewportSize({ width: 1440, height: 960 });
  await button(page, "食料・水").click();
  await expect(button(page, "懐中電灯")).toHaveCount(0);
  const detail = button(page, "飲料水の説明");
  await detail.focus();
  await page.keyboard.press("Enter");
  await expect(page.getByRole("dialog")).toContainText("ボトル");
  await page.keyboard.press("Escape");
  await expect(detail).toBeFocused();
  await detail.click();
  await button(page, "バッグに入れる").click();
  await button(page, "すべて").click();
  await button(page, "品目を検索").click();
  const search = page.getByRole("searchbox");
  await expect(search).toBeFocused();
  await search.fill("でてこない言葉");
  await button(page, "絞り込みを解除").click();
  await search.fill("かいちゅうでんとう");
  await expect(page.locator(".tile")).toHaveCount(1);
  await search.fill("ｶｲﾁｭｳﾃﾞﾝﾄｳ");
  await expect(page.locator(".tile")).toHaveCount(1);
  await search.fill("懐中");
  await expect(page.locator(".tile")).toHaveCount(1);
  await choose(page, "懐中電灯");
  await search.press("Escape");
  await expect(button(page, "品目を検索")).toBeFocused();
  await button(page, "非常食").press("Space");
  await expect(page.locator(".segments .filled")).toHaveCount(3);
  await page.keyboard.press("Control+Enter");
  await expect(page.getByRole("dialog")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(button(page, "非常食")).toBeFocused();
  await button(page, "すべて外す").click();
  await button(page, "キャンセル").click();
  await page.locator(".review-btn").click();
  const dialog = page.getByRole("dialog");
  await expect(dialog.getByRole("listitem")).toHaveCount(3);
  await button(dialog, "非常食を外す").click();
  await accessible(page);
  await button(dialog, "選び直す").click();
  await submit(page);
  await expect(page.locator(".rankings .mine")).toHaveCount(2);
  await accessible(page);
  const onlyMine = button(page, "自分が選んだ品目だけ表示");
  await expect(onlyMine).toHaveAttribute("aria-pressed", "false");
  const water = button(page, "飲料水の説明");
  const allRate = await page
    .getByRole("progressbar", { name: "飲料水の選択率" })
    .getAttribute("aria-valuetext");
  await onlyMine.click();
  await expect(onlyMine).toHaveAttribute("aria-pressed", "true");
  await expect(page.locator(".rankings tbody tr")).toHaveCount(2);
  await expect(page.getByText("2品目を表示中。CSVには全40品目を含みます。")).toBeVisible();
  await water.press("Enter");
  await expect(dialog).toContainText("ボトル");
  await expect(dialog).toContainText("みんなの選択率");
  expect(allRate).toMatch(/^\d+\.\d%$/);
  await expect(dialog).toContainText(allRate!);
  await accessible(page);
  await button(dialog, "集計に戻る").click();
  await expect(water).toBeFocused();
  const download = page.waitForEvent("download");
  await button(page, "CSV出力").click();
  const file = await download;
  expect(file.suggestedFilename()).toMatch(/_集計結果\.csv$/);
  const csv = await readFile(await file.path(), "utf8");
  expect(csv).toMatch(/^\uFEFF"アイテム名","カテゴリー","選択数","選択率\(%\)"/);
  expect(csv).toContain('"飲料水","食料・水"');
  expect(csv.split("\r\n")).toHaveLength(41);
  await onlyMine.click();
  await expect(page.locator(".rankings tbody tr")).toHaveCount(40);
  await button(page, "次の人が回答する").click();
  await expect(button(page, "飲料水")).toHaveAttribute("aria-pressed", "false");
  await expect(page.locator(".review-btn")).toBeDisabled();
});

test("keeps controls, selected items and empty slots distinct in both forced-color palettes", async ({
  page,
}) => {
  await page.emulateMedia({
    forcedColors: "active",
    colorScheme: "light",
    reducedMotion: "reduce",
  });
  await page.goto("/");
  await choose(page, "飲料水");
  for (const colorScheme of ["light", "dark"] as const) {
    await page.emulateMedia({ forcedColors: "active", colorScheme, reducedMotion: "reduce" });
    await expect(page.locator("html")).toHaveClass(new RegExp(colorScheme));
    const category = button(page, "すべて");
    await expect(category).toHaveCSS("text-decoration-line", "underline");
    await expect(button(page, "飲料水")).toHaveCSS("border-top-style", "double");
    // Let the OS color-scheme change and the selection animation settle.
    await accessible(page);
    const check = page.locator('.tile-toggle[aria-pressed="true"] .tick');
    const checkVisible = await check.evaluate((el) => {
      const style = getComputedStyle(el);
      return style.color !== style.backgroundColor;
    });
    expect(checkVisible).toBe(true);
    const slots = await page
      .locator(".segments span")
      .evaluateAll((parts) => parts.map((part) => getComputedStyle(part).backgroundColor));
    expect(slots).toHaveLength(10);
    expect(slots[0]).not.toBe(slots[1]);
  }
});

test("keeps keyboard focus on the next action when removing the last bag items", async ({
  page,
}) => {
  await page.goto("/");
  const first = button(page, "飲料水");
  await expect(first).toBeEnabled();
  await first.press("Space");
  await button(page, "非常食").press("Space");
  await button(page, "救急セット").press("Space");
  await button(page, "非常食を外す").press("Enter");
  await expect(button(page, "救急セットを外す")).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(button(page, "飲料水を外す")).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(first).toBeFocused();
  await page.keyboard.press("Space");
  await page.locator(".review-btn").press("Enter");
  const dialog = page.getByRole("dialog");
  await button(dialog, "飲料水を外す").press("Enter");
  await expect(button(dialog, "選び直す")).toBeFocused();
  await expect(button(dialog, "この内容で提出する")).toBeDisabled();
  await page.keyboard.press("Escape");
  await expect(first).toBeFocused();
  await page.keyboard.press("Space");
  await button(page, "すべて外す").press("Enter");
  await button(dialog, "すべて外す").press("Enter");
  await expect(first).toBeFocused();
});

test("keeps the bag reachable at the limit and the last item above the mobile footer", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/");
  const tiles = page.locator(".tile-toggle");
  await expect(tiles.first()).toBeEnabled();
  await button(page, "すべてのカテゴリーを表示").click();
  await button(page, "貴重品").click();
  await button(page, "カテゴリーを折りたたむ").click();
  await expect(button(page, "貴重品")).toBeVisible();
  await expect(button(page, "現金")).toBeVisible();
  await button(page, "すべて").click();
  for (let index = 0; index < 10; index++) await tiles.nth(index).click();
  await tiles.nth(10).click();
  const limit = page.getByRole("dialog", { name: "バッグは10個までです" });
  await expect(limit.getByRole("listitem")).toHaveCount(10);
  await fits(page);
  const add = button(limit, "この品目を入れる");
  await expect(limit).toContainText("トイレットペーパー");
  await expect(add).toBeDisabled();
  await button(limit, "軍手を外す").click();
  await expect(add).toBeEnabled();
  await expect(add).toBeFocused();
  await expect(add).toHaveAccessibleDescription(/トイレットペーパー.*空きができました/);
  await expect(limit.locator(".candidate")).toBeInViewport({ ratio: 0.95 });
  await add.click();
  await expect(tiles.nth(10)).toHaveAttribute("aria-pressed", "true");
  await expect(button(page, "軍手")).toHaveAttribute("aria-pressed", "false");
  await expect(page.locator(".segments .filled")).toHaveCount(10);
  await button(page, "軍手").click();
  await expect(limit).toBeVisible();
  await button(limit, "トイレットペーパーを外す").click();
  await button(limit, "選択に戻る").click();
  await choose(page, "予備の鍵");
  await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
  await expect(page.locator(".segments .filled")).toHaveCount(10);
  expect(
    await page.evaluate(() => {
      const last = document.querySelector(".tile:last-child")!;
      return (
        last.getBoundingClientRect().bottom <=
        document.querySelector(".bag")!.getBoundingClientRect().top
      );
    }),
  ).toBe(true);
  for (const [width, height] of [
    [320, 640],
    [390, 844],
    [768, 1024],
    [844, 390],
    [1024, 650],
    [1440, 960],
  ]) {
    await page.setViewportSize({ width, height });
    await fits(page);
    await expect(page.locator(".review-btn")).toBeInViewport({ ratio: 0.99 });
    await page.evaluate(() => window.scrollTo(0, 0));
    await expect(page.locator(".review-btn")).toBeInViewport({ ratio: 0.99 });
  }
  await page.setViewportSize({ width: 390, height: 844 });
  await page.evaluate(() => window.scrollTo(0, 0));
  await button(page, "テーマ切り替え").click();
  await button(page, "ダーク").click();
  await expect(page.locator("html")).toHaveClass(/dark/);
  await accessible(page);
  await button(page, "メインメニュー").click();
  await page.getByRole("link", { name: "コードで参加" }).click();
  await expect(page.getByRole("dialog")).toContainText("選択を破棄して移動しますか");
  await page.keyboard.press("Escape");
  await expect(page.locator(".segments .filled")).toHaveCount(10);
  await button(page, "メインメニュー").click();
  await page.getByRole("link", { name: "コードで参加" }).click();
  await button(page, "移動する").click();
  await expect(page.getByRole("heading", { name: "コードで参加" })).toBeVisible();
  await expect(page.locator("html")).toHaveClass(/dark/);
  await accessible(page);
  await page.getByLabel("参加コード").fill("未入力");
  await button(page, "参加する").click();
  await expect(page.getByRole("alert").filter({ hasText: "16桁" })).toBeVisible();
});

test("keeps the menu, bag and dialog actions accessible with limited space", async ({
  page,
  browserName,
}) => {
  await page.goto("/");
  await choose(page, "飲料水");
  await choose(page, "懐中電灯");
  // Chromium can vary the browser font preference independently of page
  // zoom. Exercise reflow as well as very short viewports on every engine.
  if (browserName === "chromium") {
    const session = await page.context().newCDPSession(page);
    for (const standard of [24, 32]) {
      await session.send("Page.setFontSizes", { fontSizes: { standard } });
      await expect(page.locator("body")).toHaveCSS("font-size", standard + "px");
      for (const [width, height] of [
        [320, 640],
        [390, 844],
        [901, 655],
        [1280, 800],
      ]) {
        await page.setViewportSize({ width, height });
        await expect(button(page, "メインメニュー")).toBeInViewport();
        await expect(page.locator(".review-btn")).toBeInViewport({ ratio: 0.99 });
        await fits(page);
      }
    }
    await session.send("Page.setFontSizes", { fontSizes: { standard: 16 } });
    await session.detach();
  }
  await page.setViewportSize({ width: 568, height: 280 });
  await button(page, "メインメニュー").click();
  await expect(page.getByRole("link", { name: "コードで参加" })).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(button(page, "メインメニュー")).toBeFocused();
  await page.locator(".review-btn").click();
  const dialog = page.getByRole("dialog", { name: "中身を確認" });
  await expect(dialog.getByRole("listitem")).toHaveCount(2);
  await fits(page);
  const edit = button(dialog, "選び直す");
  await edit.focus();
  await expect(edit).toBeInViewport();
  await page.keyboard.press("Enter");
  await expect(dialog).toHaveCount(0);
  await expect(page.locator(".segments .filled")).toHaveCount(2);
});

test("requires a durable retry record before submitting on a shared device", async ({ page }) => {
  await page.goto("/");
  await choose(page, "懐中電灯");
  await page.evaluate(() => {
    const saveInTab = sessionStorage.setItem.bind(sessionStorage);
    const saveLocally = localStorage.setItem.bind(localStorage);
    Storage.prototype.setItem = function (key, value) {
      if (this === sessionStorage && key.startsWith("wakabo-ballot-"))
        throw new DOMException("Storage full", "QuotaExceededError");
      if (this === sessionStorage) saveInTab(key, value);
      else saveLocally(key, value);
    };
  });
  let posted = false;
  page.on("request", (request) => {
    if (request.url().includes("/submit/")) posted = true;
  });
  await page.locator(".review-btn").click();
  await button(page, "この内容で提出する").click();
  const dialog = page.getByRole("dialog");
  await expect(dialog.getByRole("alert")).toContainText("回答を一時保存できません");
  await expect(button(dialog, "同じ回答を再送する")).toHaveCount(0);
  await button(dialog, "選び直す").click();
  await expect(button(page, "懐中電灯")).toHaveAttribute("aria-pressed", "true");
  expect(posted).toBe(false);
});

test("a lost acknowledgement is recovered on reload without counting twice", async ({ page }) => {
  await page.goto("/");
  await choose(page, "携帯ラジオ");
  const submissions: string[] = [];
  let previous = 0;
  await page.route("**/api/workspace/submit/*", async (route) => {
    const request = route.request();
    submissions.push(request.postData()!);
    const response = await route.fetch({ maxRedirects: 0 });
    expect(response.ok()).toBe(true);
    if (submissions.length === 1) {
      const view = await route.fetch({
        maxRedirects: 0,
        url: request.url().replace("/submit/", "/results/"),
        method: "GET",
        postData: "",
      });
      previous = (await view.json()).aggregate.submittedCount;
      await route.abort("failed");
    } else {
      expect(await response.json()).toMatchObject({ submitted: true, replayed: true });
      await route.fulfill({ response });
    }
  });
  await page.locator(".review-btn").click();
  await button(page, "この内容で提出する").click();
  await expect(page.getByRole("dialog").getByRole("alert")).toBeVisible();
  await page.reload();
  await expect(page.locator(".pending-banner")).toBeVisible();
  await expect(button(page, "非常食")).toBeDisabled();
  await page.locator(".review-btn").click();
  await button(page, "同じ回答を再送する").click();
  await expect(page.locator(".total-count strong")).toHaveText(String(previous));
  expect(submissions).toEqual([submissions[0], submissions[0]]);
  expect(
    await page.evaluate(() =>
      Object.keys(sessionStorage).filter((key) => key.startsWith("wakabo-ballot-")),
    ),
  ).toEqual([]);
});

test("shows a safe recovery route for an unknown address", async ({ page }) => {
  const response = await page.goto("/missing-work");
  expect(response?.status()).toBe(404);
  await expect(page.getByRole("heading", { name: "ページがありません" })).toBeVisible();
  await accessible(page);
  await page.getByRole("link", { name: "公開ワークに戻る" }).click();
  await expect(button(page, "飲料水")).toBeEnabled();
});

test("keeps a rejected submission out of the retry queue and supports a fresh join", async ({
  page,
}) => {
  await page.goto("/");
  await choose(page, "軍手");
  await page.route(
    "**/api/workspace/submit/*",
    async (route) => {
      await route.fulfill({ status: 409, json: { error: "このセッションは受付を終了しました。" } });
    },
    { times: 1 },
  );
  await page.locator(".review-btn").click();
  await button(page, "この内容で提出する").click();
  await expect(page.getByRole("dialog").getByRole("alert")).toContainText("受付を終了");
  await button(page, "参加し直す").click();
  await expect(button(page, "軍手")).toBeEnabled();
  await expect(page.locator(".pending-banner")).toHaveCount(0);
  expect(
    await page.evaluate(() =>
      Object.keys(sessionStorage).filter((key) => key.startsWith("wakabo-ballot-")),
    ),
  ).toEqual([]);
});

test("shows the prompt before joining and ignores a late reply after choosing practice", async ({
  page,
}) => {
  const joining = Promise.withResolvers<Route>();
  await page.route("**/api/workspace/join", (route) => joining.resolve(route), { times: 1 });
  await page.setViewportSize({ width: 320, height: 568 });
  const initial = await page.goto("/");
  expect((await initial!.text()).replaceAll(/<wbr\s*\/?>/g, "")).toContain("何を持っていく？");
  const route = await joining.promise;
  const response = await route.fetch({ maxRedirects: 0 });
  expect(response.ok()).toBe(true);
  const heading = page.getByRole("heading", { name: "何を持っていく？" });
  const practice = button(page, "ひとりで練習する");
  await expect(heading).toBeVisible();
  await expect(page.getByText("公開ワークを確認中…")).toBeVisible();
  await expect(practice).toBeInViewport();
  await expect(page.locator(".tile-toggle")).toHaveCount(0);
  await accessible(page);
  await practice.click();
  await expect(heading).toBeFocused();
  await route.fulfill({ response });
  await choose(page, "飲料水");
  await expect(page.locator(".practice-hint")).toContainText("送信されません");
  await page.locator(".review-btn").click();
  await button(page, "リストを作る").click();
  await expect(page.locator(".checklist li")).toHaveCount(1);
});

test("keeps practice separate on connection failure and asks before replacing the bag", async ({
  page,
}) => {
  await page.route(
    "**/api/workspace/join",
    async (route) => {
      await route.abort("failed");
    },
    { times: 1 },
  );
  await page.goto("/");
  await expect(page.locator(".practice-hint")).toContainText("公開ワークに接続できません");
  await choose(page, "食料");
  await button(page, "公開ワークを確認").click();
  await button(page, "キャンセル").click();
  await expect(button(page, "食料")).toHaveAttribute("aria-pressed", "true");
  await button(page, "公開ワークを確認").click();
  const confirm = page.getByRole("dialog");
  await button(confirm, "公開ワークを確認").click();
  await expect(page.locator(".work-identity")).toContainText("防災ワークショップ");
  await expect(button(page, "食料")).toHaveAttribute("aria-pressed", "false");
});

test("reveals the wait time after throttling and preserves all ten items in a small dialog", async ({
  page,
}) => {
  await page.setViewportSize({ width: 320, height: 568 });
  await page.goto("/");
  const choices = page.locator(".tile-toggle");
  await expect(choices.first()).toBeEnabled();
  for (let i = 0; i < 10; i++) await choices.nth(i).click();
  await page.route(
    "**/api/workspace/submit/*",
    async (route) => {
      await route.fulfill({
        status: 429,
        headers: { "Retry-After": "2" },
        json: { error: "しばらくお待ちください。" },
      });
    },
    { times: 1 },
  );
  await page.locator(".review-btn").click();
  const dialog = page.getByRole("dialog");
  await button(dialog, "この内容で提出する").click();
  const alert = dialog.getByRole("alert");
  await expect(alert).toContainText("約2秒後");
  await expect(alert).toBeInViewport({ ratio: 0.95 });
  await expect(dialog.getByRole("listitem")).toHaveCount(10);
  await expect(button(dialog, "同じ回答を再送する")).toBeInViewport({ ratio: 0.95 });
  const body = dialog.getByRole("region", { name: "中身を確認" });
  await expect(body).toHaveAttribute("tabindex", "0");
  await body.focus();
  await expect(body).toBeFocused();
  await page.keyboard.press("PageUp");
  await expect
    .poll(() => body.evaluate((e) => e.scrollTop + e.clientHeight < e.scrollHeight - 16))
    .toBe(true);
  await accessible(page);
});

test("keeps the bag and long custom labels usable with 100 categories", async ({
  page,
  baseURL,
}) => {
  const name = "総合防災訓練".repeat(16);
  const items = Array.from({ length: 100 }, (_, index) => ({
    id: "item-" + index,
    name: index === 0 ? "あ".repeat(100) : "独自の道具 " + index,
    icon: "line-package",
    description: "備えの説明を読んでみよう。",
    category: "分類".repeat(29) + index,
  }));
  await page.route(baseURL + "/api/workspace/join", async (route) => {
    await route.fulfill({
      status: 200,
      json: {
        session: {
          id: "long-label-check",
          name,
          kind: "lesson",
          generation: 1,
          status: "open",
          catalog: {
            id: "custom",
            name: "長い名前の練習",
            items,
            version: 1,
            createdAt: new Date().toISOString(),
          },
        },
        team: { id: "team-50", teamNumber: 50 },
      },
    });
  });
  await page.setViewportSize({ width: 901, height: 581 });
  await page.goto("/join");
  await page.getByLabel("参加コード").fill("0123 4567 89AB CDEF");
  await button(page, "参加する").click();
  const tiles = page.locator(".tile-toggle");
  await expect(tiles).toHaveCount(100);
  await expect(tiles.first()).toBeEnabled();
  await expect(page.locator(".review-btn")).toBeInViewport({ ratio: 0.99 });
  await page.locator(".work-name").click();
  const dialog = page.getByRole("dialog");
  await expect(dialog).toContainText(name);
  await page.keyboard.press("Escape");
  await page.setViewportSize({ width: 320, height: 568 });
  await page.getByLabel("カテゴリー", { exact: true }).selectOption(items[99].category);
  await expect(tiles).toHaveCount(1);
  await choose(page, items[99].name);
  await fits(page);
  await page.getByLabel("カテゴリー", { exact: true }).selectOption("");
  await page.setViewportSize({ width: 844, height: 390 });
  await page.locator(".tile-info").first().click();
  await expect(dialog).toContainText(items[0].name);
  await expect(button(dialog, "バッグに入れる")).toBeInViewport({ ratio: 0.99 });
  expect(await dialog.locator(".modal-body").evaluate((body) => body.clientHeight)).toBeGreaterThan(
    100,
  );
  await accessible(page);
});
