import { defineConfig, devices } from "@playwright/test";
const system = process.env.CHAT_SYSTEM_TEST === "1";
if (system && !process.env.CHAT_SYSTEM_SOCKET_URL)
  throw new Error(
    "CHAT_SYSTEM_SOCKET_URL is required for real backend verification",
  );
export default defineConfig({
  testDir: "./tests/e2e",
  testIgnore: system ? /chat\.spec\.ts/ : /system\.spec\.ts/,
  fullyParallel: false,
  workers: 1,
  retries: process.env.CI ? 1 : 0,
  timeout: 30000,
  expect: { timeout: 10000 },
  outputDir: system
    ? "tests/artifacts/system/results"
    : "tests/artifacts/results",
  reporter: [
    ["list"],
    [
      "html",
      {
        outputFolder: system
          ? "tests/artifacts/system/report"
          : "tests/artifacts/report",
        open: "never",
      },
    ],
  ],
  use: {
    baseURL: system ? "http://localhost:5173" : "http://127.0.0.1:3100",
    proxy:
      system && process.env.HTTPS_PROXY
        ? { server: process.env.HTTPS_PROXY, bypass: "localhost,127.0.0.1" }
        : undefined,
    trace: "retain-on-failure",
    screenshot: "only-on-failure",
  },
  projects: system
    ? [
        {
          name: "system",
          use: {
            ...devices["Desktop Chrome"],
            launchOptions: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE
              ? { executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE }
              : {},
          },
        },
      ]
    : [
        {
          name: "chromium",
          use: {
            ...devices["Desktop Chrome"],
            launchOptions: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE
              ? { executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE }
              : {},
          },
        },
        {
          name: "webkit",
          use: { ...devices["Desktop Safari"] },
          grep: process.env.CHAT_E2E_FULL ? undefined : /@input|@layout/,
        },
        { name: "firefox", use: { ...devices["Desktop Firefox"] } },
      ],
  webServer: [
    ...(!system
      ? [
          {
            command:
              "CHAT_TEST_SERVER=1 node --experimental-strip-types tests/support/chat-server.ts",
            url: "http://127.0.0.1:4100/health",
            reuseExistingServer: false,
          },
        ]
      : []),
    {
      command: `npm run build && npm start -- --hostname 0.0.0.0 --port ${system ? 5173 : 3100}`,
      url: system ? "http://localhost:5173" : "http://127.0.0.1:3100",
      timeout: 180000,
      env: {
        NEXT_PUBLIC_SOCKET_URL: system
          ? process.env.CHAT_SYSTEM_SOCKET_URL!
          : "http://127.0.0.1:4100",
      },
      reuseExistingServer: false,
    },
  ],
});
