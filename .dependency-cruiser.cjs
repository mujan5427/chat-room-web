const { existsSync, globSync, readFileSync, readdirSync } =
  process.getBuiltinModule("node:fs");
const { createRequire } = process.getBuiltinModule("node:module");
const { join } = process.getBuiltinModule("node:path");
const ts = createRequire(__filename)("typescript");

const source = "^src/";
const testCode = "(?:^|/)(?:__tests__|tests)/|\\.(?:test|spec)\\.[cm]?[jt]sx?$";
const production = { path: source, pathNot: testCode };

// Match the same module at its original location or anywhere in the Chat feature.
function chatModulePath(legacyDirectory, filePattern) {
  const featureRoot = "src/features/chat/";
  return `^(?:src/${legacyDirectory}/|${featureRoot}|${featureRoot}.*/)${filePattern}$`;
}

const chatUi = chatModulePath("components", "chat-room\\.tsx");
const chatHooks = chatModulePath("hooks", "use-chat-(?:room|socket)\\.ts");
const chatStore = chatModulePath("stores", "chat-ui-store\\.ts");
const chatProtocol = chatModulePath("lib", "chat-protocol\\.ts");
const chatSocket = chatModulePath("lib", "socket\\.ts");
const chatModules = [chatUi, chatHooks, chatStore, chatProtocol, chatSocket];
const socketPackage = "socket\\.io-client(?:/|$)";
const socketTarget = `^(?:node_modules/)?${socketPackage}`;
const socketSpecifier = new RegExp(`^(?:(?:.*/)?node_modules/)?${socketPackage}`);
const socketSourceExclusions = [testCode, "^src/lib/socket\\.ts$"];
const socketExcludedSource = new RegExp(socketSourceExclusions.join("|"));
const features = [...chatModules, "^src/features/[^/]+/"];
const sharedHttp = "^src/lib/http\\.ts$";
const shared = [
  sharedHttp,
  "^src/lib/(?:env|env-schema|query-client)\\.ts$",
  "^src/shared/",
];
const app = "^src/app/";

const featureDirectory = join(__dirname, "src/features");
const featurePaths = new Map([["chat", chatModules]]);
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

function isSocketSpecifier(node) {
  return !!node && ts.isStringLiteralLike(node) && socketSpecifier.test(node.text);
}

function hasRuntimeSocketImport(node) {
  if (ts.isImportDeclaration(node) && isSocketSpecifier(node.moduleSpecifier)) {
    const clause = node.importClause;
    if (!clause) return true;
    if (clause.isTypeOnly) return false;
    if (clause.name || !clause.namedBindings || !ts.isNamedImports(clause.namedBindings)) {
      return true;
    }

    const { elements } = clause.namedBindings;
    return elements.length === 0 || elements.some((element) => !element.isTypeOnly);
  }

  if (ts.isExportDeclaration(node) && isSocketSpecifier(node.moduleSpecifier)) {
    if (node.isTypeOnly) return false;
    if (!node.exportClause || !ts.isNamedExports(node.exportClause)) return true;

    const { elements } = node.exportClause;
    return elements.length === 0 || elements.some((element) => !element.isTypeOnly);
  }

  if (ts.isImportEqualsDeclaration(node)) {
    const reference = node.moduleReference;
    return (
      !node.isTypeOnly &&
      ts.isExternalModuleReference(reference) &&
      isSocketSpecifier(reference.expression)
    );
  }

  if (
    ts.isCallExpression(node) &&
    isSocketSpecifier(node.arguments[0]) &&
    (node.expression.kind === ts.SyntaxKind.ImportKeyword ||
      (ts.isIdentifier(node.expression) && node.expression.text === "require"))
  ) {
    return true;
  }

  return ts.forEachChild(node, hasRuntimeSocketImport);
}

// The extractor can label a default value plus inline types as type-only, and
// can deduplicate a dynamic import against an earlier import() type query.
// Import-equals edges also lack a type-only marker.
const socketRuntimeSources = globSync("src/**/*.{js,jsx,ts,tsx,cjs,cts,mjs,mts}", {
  cwd: __dirname,
})
  .map((path) => path.replaceAll("\\", "/"))
  .filter((path) => !socketExcludedSource.test(path))
  .filter((path) => {
    const code = readFileSync(join(__dirname, path), "utf8");
    const syntax = ts.createSourceFile(path, code, ts.ScriptTarget.Latest);
    return hasRuntimeSocketImport(syntax);
  })
  .map((path) => `^${RegExp.escape(path)}$`);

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
      from: { path, pathNot: testCode },
      to: { path: chatModules, pathNot: [testCode, ...allowed] },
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
      from: {
        path: source,
        pathNot: [...socketSourceExclusions, ...socketRuntimeSources],
      },
      to: {
        path: socketTarget,
        dependencyTypesNot: ["type-only", "type-import", "import-equals"],
      },
    },
    ...(socketRuntimeSources.length
      ? [{
          name: "no-forbidden-imports-socket-io-client-runtime",
          severity: "error",
          from: { path: socketRuntimeSources },
          to: { path: socketTarget },
        }]
      : []),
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
    // Keep package paths under node_modules when the pre-commit snapshot links it.
    preserveSymlinks: true,
    doNotFollow: { path: "(?:^|/)node_modules/" },
  },
};
