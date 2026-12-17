import { defineConfig, type Project } from "@playwright/test";
import { assertLocal } from "./src/server/config.ts";

// Never let a browser test use a live Auth or Firestore project.
assertLocal(process.env);
const baseURL = "http://127.0.0.1:3100";

function project(browserName: "chromium" | "firefox" | "webkit"): Project {
  return {
    name: browserName,
    use: {
      browserName,
      launchOptions: {
        executablePath:
          process.env["PLAYWRIGHT_" + browserName.toUpperCase() + "_EXECUTABLE_PATH"] || undefined,
      },
    },
  };
}

export default defineConfig({
  testDir: "e2e",
  timeout: 60_000,
  expect: { timeout: 8_000 },
  workers: 1,
  forbidOnly: true,
  reporter: "list",
  // Do not persist Auth traffic, participation codes or tab state as test artifacts.
  use: {
    baseURL,
    locale: "ja-JP",
    timezoneId: "Asia/Tokyo",
    viewport: { width: 1440, height: 960 },
  },
  webServer: {
    command: "npm run start -- --hostname 127.0.0.1 --port 3100",
    url: baseURL,
    reuseExistingServer: false,
    timeout: 60_000,
  },
  projects:
    process.env.E2E_ALL_BROWSERS === "true"
      ? [project("chromium"), project("firefox"), project("webkit")]
      : [project("chromium")],
});
