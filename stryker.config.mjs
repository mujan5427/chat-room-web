const config = {
  testRunner: "vitest",
  vitest: { configFile: "vitest.config.mts" },
  mutate: [
    "src/lib/chat-protocol.ts",
    "src/hooks/use-chat-room.ts",
    "src/hooks/use-chat-socket.ts",
  ],
  coverageAnalysis: "perTest",
  concurrency: 2,
  // Generated reports/build output are not inputs to Unit or DOM Integration.
  ignorePatterns: ["/tests/artifacts/**", "/coverage/**", "/.next/**"],
  reporters: ["clear-text", "progress", "html", "json"],
  htmlReporter: { fileName: "coverage/mutation/index.html" },
  jsonReporter: { fileName: "coverage/mutation/mutation.json" },
  thresholds: { high: 90, low: 80, break: 80 },
  tempDirName: "tests/artifacts/stryker-tmp",
};

export default config;
