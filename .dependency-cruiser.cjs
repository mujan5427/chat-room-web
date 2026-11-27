const { existsSync, readdirSync } = process.getBuiltinModule("node:fs");
const { join } = process.getBuiltinModule("node:path");

const source = "^src/";
const testCode = "(?:^|/)(?:__tests__|tests)/|\\.(?:test|spec)\\.[cm]?[jt]sx?$";
const production = { path: source, pathNot: testCode };

// Chat still lives in the original directories. Keep these paths until it moves.
const chatUi = "^src/components/chat-room\\.tsx$";
const chatHooks = "^src/hooks/use-chat-(?:room|socket)\\.ts$";
const chatStore = "^src/stores/chat-ui-store\\.ts$";
const chatProtocol = "^src/lib/chat-protocol\\.ts$";
const chatSocket = "^src/lib/socket\\.ts$";
const legacyChat = [chatUi, chatHooks, chatStore, chatProtocol, chatSocket];
const features = [...legacyChat, "^src/features/[^/]+/"];
const sharedHttp = "^src/lib/http\\.ts$";
const shared = [
  sharedHttp,
  "^src/lib/(?:env|env-schema|query-client)\\.ts$",
  "^src/shared/",
];
const app = "^src/app/";

const featureDirectory = join(__dirname, "src/features");
const featurePaths = new Map([["chat", legacyChat]]);
if (existsSync(featureDirectory)) {
  for (const entry of readdirSync(featureDirectory, { withFileTypes: true })) {
    if (!entry.isDirectory()) continue;

    // Keep literal dollar signs out of dependency-cruiser's $n substitutions.
    const directory = RegExp.escape(entry.name).replaceAll("\\$", "\\x24");
    const paths = featurePaths.get(entry.name) ?? [];
    featurePaths.set(entry.name, [...paths, `^src/features/${directory}/`]);
  }
}

// These checks target project layers. Third-party imports have separate rules.
const chatLayers = [
  { name: "ui", path: chatUi, allowed: [chatHooks, chatStore, chatProtocol] },
  {
    name: "hooks",
    path: chatHooks,
    allowed: [chatHooks, chatStore, chatProtocol, chatSocket],
  },
  {
    name: "store-and-socket",
    path: [chatStore, chatSocket],
    allowed: [chatProtocol],
  },
  { name: "protocol", path: chatProtocol, allowed: [] },
];

module.exports = {
  forbidden: [
    {
      name: "no-circular-dependencies",
      severity: "error",
      from: production,
      to: { ...production, circular: true, viaOnly: production },
    },
    ...Array.from(featurePaths, ([name, paths]) => ({
      name: `no-cross-feature-dependencies-${name}`,
      severity: "error",
      from: { path: paths, pathNot: testCode },
      to: { path: features, pathNot: paths },
    })),
    {
      name: "shared-cannot-depend-on-features",
      severity: "error",
      from: { path: shared, pathNot: testCode },
      to: { path: features },
    },
    {
      name: "layer-dependency-direction-app",
      severity: "error",
      from: { path: [...features, ...shared], pathNot: testCode },
      to: { path: app },
    },
    ...chatLayers.map(({ name, path, allowed }) => ({
      name: `layer-dependency-direction-chat-${name}`,
      severity: "error",
      from: { path },
      to: { path: legacyChat, ...(allowed.length && { pathNot: allowed }) },
    })),
    {
      name: "no-forbidden-imports-axios",
      severity: "error",
      from: { path: source, pathNot: [testCode, sharedHttp] },
      to: { path: "^(?:node_modules/)?axios(?:/|$)" },
    },
    {
      name: "no-forbidden-imports-socket-io-client",
      severity: "error",
      from: { path: source, pathNot: [testCode, chatSocket] },
      to: {
        path: "^(?:node_modules/)?socket\\.io-client(?:/|$)",
        dependencyTypesNot: ["type-only"],
      },
    },
    {
      name: "no-forbidden-imports-tests",
      severity: "error",
      from: production,
      to: {
        path: [
          testCode,
          "^(?:node_modules/)?(?:vitest|@playwright/test|@testing-library/[^/]+)(?:/|$)",
        ],
      },
    },
  ],
  options: {
    tsConfig: { fileName: "tsconfig.json" },
    tsPreCompilationDeps: true,
    doNotFollow: { path: "(?:^|/)node_modules/" },
  },
};
