import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

const alias = { "@": fileURLToPath(new URL("./src", import.meta.url)) };
export default defineConfig({
  test: {
    reporters: [
      "default",
      ["junit", { outputFile: "tests/artifacts/vitest.xml" }],
    ],
    projects: [
      {
        resolve: { alias },
        test: {
          name: "unit",
          environment: "node",
          clearMocks: true,
          include: ["src/**/*.test.ts", "src/**/*.test.tsx"],
          exclude: ["**/*.integration.test.*"],
        },
      },
      {
        resolve: { alias },
        test: {
          name: "integration",
          environment: "jsdom",
          clearMocks: true,
          include: [
            "src/**/*.integration.test.*",
            ...(process.env.STRYKER_MUTATION
              ? []
              : ["tests/**/*.integration.test.ts"]),
          ],
        },
      },
    ],
    coverage: {
      provider: "v8",
      include: [
        "src/lib/chat-protocol.ts",
        "src/lib/socket.ts",
        "src/lib/env.ts",
        "src/lib/env-schema.ts",
        "src/hooks/use-chat*.ts",
        "src/components/chat-room.tsx",
      ],
      reporter: ["text", "html", "json-summary", "lcov"],
      thresholds: {
        statements: 80,
        lines: 80,
        functions: 80,
        branches: 75,
        "src/lib/chat-protocol.ts": {
          statements: 90,
          lines: 90,
          functions: 90,
          branches: 85,
        },
        "src/hooks/use-chat*.ts": {
          perFile: true,
          statements: 90,
          lines: 90,
          functions: 90,
          branches: 85,
        },
      },
    },
  },
});
