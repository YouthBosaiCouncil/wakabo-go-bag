import {
  test as base,
  expect,
  type BrowserContext,
  type Page,
  type Locator,
} from "@playwright/test";
import { AxeBuilder } from "@axe-core/playwright";

const errors = new WeakMap<BrowserContext, string[]>();
export const test = base.extend({});
export { expect };

test.beforeEach(async ({ context, baseURL }) => {
  const problems: string[] = [];
  errors.set(context, problems);
  context.on("weberror", (error) => problems.push(error.error().name));
  context.on("console", (message) => {
    if (
      /Content[- ]Security[- ]Policy|violates the following|hydration failed|Minified React error/i.test(
        message.text(),
      )
    )
      problems.push("Browser policy or hydration error " + message.type());
  });
  // Regressions must fail before a credential can leave this machine.
  await context.route("**/*", async (route) => {
    const url = new URL(route.request().url());
    if (
      url.origin === baseURL ||
      url.origin === "http://127.0.0.1:9099" ||
      ["blob:", "data:"].includes(url.protocol)
    ) {
      return route.continue();
    }
    problems.push("Unexpected request to " + url.origin);
    await route.abort();
  });
});

test.afterEach(({ context }) => {
  expect(errors.get(context)).toEqual([]);
});

export const button = (view: Page | Locator, name: string) =>
  view.getByRole("button", { name, exact: true });
export const session = (page: Page, name: string) =>
  page.locator(".directory-row").filter({
    has: page.getByRole("heading", { name, exact: true }),
  });

export async function login(page: Page) {
  await page.goto("/admin");
  await page.getByLabel("メールアドレス").fill("qa-admin@example.test");
  await page.getByLabel("パスワード", { exact: true }).fill("local-only-test-password");
  await button(page, "ログイン").click();
  await expect(page.getByRole("list", { name: "セッション一覧" })).toBeVisible();
}

export async function fits(page: Page) {
  const overflow = await page.evaluate(() => {
    const root = document.documentElement;
    const broken = Array.from(
      document.querySelectorAll("main, dialog[open], .modal-body, .modal-foot, .bag"),
    )
      .filter((element) => element.scrollWidth > element.clientWidth + 1)
      .map((element) => element.className);
    if (root.scrollWidth > root.clientWidth) broken.unshift("document");
    return broken;
  });
  expect(overflow).toEqual([]);
}

export async function accessible(page: Page) {
  // Check each state after the dialog entrance and font swap, including
  // keyboard-reachable controls, without excluding any regions or rules.
  await page.evaluate(async () => {
    await document.fonts.ready;
    await Promise.allSettled(
      document
        .getAnimations()
        .filter((animation) => animation.effect?.getTiming().iterations !== Infinity)
        .map((animation) => animation.finished),
    );
  });
  await fits(page);
  const { violations } = await new AxeBuilder({ page })
    .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"])
    .analyze();
  expect(
    violations.map(({ id, nodes }) => ({
      id,
      nodes: nodes.map(({ target, failureSummary }) => ({ target, failureSummary })),
    })),
  ).toEqual([]);
}

export async function choose(page: Page, name: string) {
  const tile = button(page, name);
  await tile.click();
  await expect(tile).toHaveAttribute("aria-pressed", "true");
}

export async function submit(page: Page) {
  await page.locator(".review-btn").click();
  await button(page, "この内容で提出する").click();
  await expect(page.getByRole("heading", { name: "みんなのバッグ" })).toBeVisible();
  await expect(page.getByRole("table")).toBeVisible();
}
