import { spawnSync } from "node:child_process";
import {
  copyFileSync,
  mkdirSync,
  mkdtempSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import type { ICruiseResult } from "dependency-cruiser";
import { expect, it } from "vitest";

function cruiseSources(
  sources: Record<string, string>,
  rootFiles: Record<string, string> = {},
) {
  const root = process.cwd();
  const fixture = mkdtempSync(join(tmpdir(), "dependency-cruiser-"));

  try {
    const socketPackage = join(fixture, "node_modules/socket.io-client");
    mkdirSync(socketPackage, { recursive: true });
    for (const name of ["typescript", "dependency-cruiser"]) {
      const path = `node_modules/${name}`;
      symlinkSync(join(root, path), join(fixture, path), "junction");
    }
    writeFileSync(
      join(socketPackage, "package.json"),
      '{"name":"socket.io-client","main":"index.js"}',
    );
    writeFileSync(join(socketPackage, "index.js"), "export const io = () => ({});");
    for (const file of [
      ".dependency-cruiser.cjs",
      "scripts/dependency-paths.cjs",
      "scripts/lint-deps.mjs",
      "tsconfig.json",
    ]) {
      const target = join(fixture, file);
      mkdirSync(dirname(target), { recursive: true });
      copyFileSync(join(root, file), target);
    }

    const sourceFiles = Object.entries(sources).map(
      ([file, code]) => [`src/${file}`, code] as const,
    );
    for (const [file, code] of [...sourceFiles, ...Object.entries(rootFiles)]) {
      const path = join(fixture, file);
      mkdirSync(dirname(path), { recursive: true });
      writeFileSync(path, code);
    }

    const result = spawnSync(
      process.execPath,
      [
        "scripts/lint-deps.mjs", "--output-type", "json",
      ],
      { cwd: fixture, encoding: "utf8", timeout: 15_000 },
    );

    expect(result.error).toBeUndefined();
    expect(result.stderr).toBe("");
    const { summary } = JSON.parse(result.stdout) as ICruiseResult;
    expect(result.status).toBe(summary.error > 0 ? 1 : 0);
    return summary.violations;
  } finally {
    rmSync(fixture, { recursive: true, force: true });
  }
}

it.each([
  { name: "reports a type-only src cycle alongside cycles through scripts", includeCycle: true },
  { name: "allows cycles that all pass through scripts", includeCycle: false },
])("$name", ({ includeCycle }) => {
  const bridgeImport = 'import type { Bridge } from "../scripts/bridge";';
  const violations = cruiseSources({
    "a.ts": `${bridgeImport}
import type { B } from "@/b";
export type A = { next?: B; bridge?: Bridge };`,
    "b.ts": `${bridgeImport}
import type { C } from "@/c";
export type B = { next?: C; bridge?: Bridge };`,
    "c.ts": includeCycle ? `${bridgeImport}
import type { A } from "@/a";
export type C = { next?: A; bridge?: Bridge };` : `${bridgeImport}
export type C = { bridge?: Bridge };`,
  }, {
    "scripts/bridge.ts": `import type { A } from "@/a";
import type { B } from "@/b";
import type { C } from "@/c";
export type Bridge = A | B | C;`,
  });

  const cycles = violations.filter(({ rule }) => rule.name === "no-circular-dependencies");
  if (includeCycle) {
    expect(cycles).toHaveLength(1);
    expect(cycles[0]).toMatchObject({
      type: "cycle",
      rule: { severity: "error" },
      cycle: [
        { name: "src/a.ts" },
        { name: "src/b.ts" },
        { name: "src/c.ts" },
      ],
    });
  } else {
    expect(violations).toEqual([]);
  }
});

it("checks the tests route as production code and protects actual test files", () => {
  const socketImport = 'export { io } from "socket.io-client";';
  const testFiles = [
    "src/app/tests/page.test.tsx",
    "src/app/tests/example.spec.ts",
    "src/app/__tests__/helper.ts",
    "tests/helper.ts",
  ];
  const violations = cruiseSources(
    {
      "app/tests/page.tsx": `${socketImport}\nexport * from "./cycle";`,
      "app/tests/cycle.ts": 'export * from "./page";',
      "app/page.tsx": `export * from "./tests/page";
export * from "./tests/page.test";
export * from "./tests/example.spec";
export * from "./__tests__/helper";
export * from "../../tests/helper";`,
      "app/tests/page.test.tsx": socketImport,
      "app/tests/example.spec.ts": socketImport,
      "app/__tests__/helper.ts": socketImport,
    },
    { "tests/helper.ts": socketImport },
  );

  const cycles = violations
    .filter(({ rule }) => rule.name === "no-circular-dependencies")
    .map(({ from, to }) => [from, to].sort());
  expect(cycles).toContainEqual([
    "src/app/tests/cycle.ts",
    "src/app/tests/page.tsx",
  ]);
  const runtimeImports = violations.filter(({ rule }) =>
    rule.name.startsWith("no-forbidden-imports-socket-io-client"),
  );
  expect(runtimeImports.map(({ from }) => from)).toEqual(["src/app/tests/page.tsx"]);
  const testImports = violations.filter(
    ({ rule }) => rule.name === "no-forbidden-imports-tests",
  );
  for (const { from } of testImports) {
    expect(from).toBe("src/app/page.tsx");
  }
  expect(testImports.map(({ to }) => to).sort()).toEqual(testFiles.sort());
});

it("allows Socket.IO type references and rejects runtime imports outside socket.ts", () => {
  const query = 'export type SocketType = import("socket.io-client").Socket;';
  const dynamic = 'export const loadSocket = () => import("socket.io-client");';
  const typeImportEquals = 'import type socket = require("socket.io-client");';
  const runtimeImports = {
    "mixed.ts": 'import { io, type Socket } from "socket.io-client";',
    "default-and-type.ts": 'import client, { type Socket } from "socket.io-client";',
    "dynamic.ts": dynamic,
    "features/chat/socket.ts": dynamic,
    "query-and-dynamic.ts": `${query}\n${dynamic}`,
    "runtime-import-equals.cts": 'import socket = require("socket.io-client");',
    "type-import-equals-and-require.cts": `${typeImportEquals}\nrequire("socket.io-client");`,
  };
  const violations = cruiseSources({
    ...runtimeImports,
    "type-only.ts": 'import type { Socket } from "socket.io-client";',
    "inline-type.ts": 'import { type Socket } from "socket.io-client";',
    "type-query.ts": query,
    "type-import-equals.cts": typeImportEquals,
    "lib/socket.ts": `${query}\n${dynamic}`,
    "socket.test.ts": dynamic,
  });

  expect(violations.map(({ from }) => from).sort()).toEqual(
    Object.keys(runtimeImports).map((file) => `src/${file}`).sort(),
  );
  for (const violation of violations) {
    expect(violation).toMatchObject({
      to: "node_modules/socket.io-client/index.js",
      rule: { severity: "error" },
    });
    expect(violation.rule.name).toMatch(/^no-forbidden-imports-socket-io-client/);
  }
});

const legacyChat = {
  ui: "components/chat-room.tsx",
  hook: "hooks/use-chat-room.ts",
  socket: "lib/socket.ts",
  protocol: "lib/chat-protocol.ts",
};
const movedChat = {
  ui: "features/chat/chat-room.tsx",
  hook: "features/chat/hooks/internal/use-chat-room.ts",
  socket: "features/chat/socket.ts",
  protocol: "features/chat/lib/chat-protocol.ts",
};

it("rejects imports across old and new Chat layers for newly named components", () => {
  const view = "features/chat/components/chat-panel.tsx";
  const violations = cruiseSources({
    [legacyChat.protocol]: `import type { ChatPanel } from "@/features/chat/components/chat-panel";
export type Panel = typeof ChatPanel;`,
    [view]: `import { createSocket } from "@/lib/socket";
export const ChatPanel = createSocket;`,
    [legacyChat.socket]: "export function createSocket() {}",
  });

  expect(violations).toHaveLength(2);
  expect(violations.find(({ from }) => from === `src/${legacyChat.protocol}`)).toMatchObject({
    to: `src/${view}`,
    rule: { severity: "error", name: "layer-dependency-direction-chat-protocol" },
  });
  expect(violations.find(({ from }) => from === `src/${view}`)).toMatchObject({
    to: `src/${legacyChat.socket}`,
    rule: { severity: "error", name: "layer-dependency-direction-chat-ui" },
  });
});

it("allows the existing dependency direction for newly named Chat modules", () => {
  const violations = cruiseSources({
    "features/chat/panel.tsx": 'export * from "./hooks/reconnect";',
    "features/chat/hooks/reconnect.ts": `export * from "../socket/connect";
export * from "../stores/preferences";`,
    "features/chat/socket/connect.ts": 'export * from "../protocol/decode";',
    "features/chat/stores/preferences.ts": 'export * from "../protocol/decode";',
    "features/chat/protocol/decode.ts": "export function decode() {}",
  });

  expect(violations).toEqual([]);
});

it("reports Chat dependencies with an unclassified source or target", () => {
  const helper = "features/chat/helper.ts";
  const violations = cruiseSources({
    [legacyChat.protocol]: 'export * from "@/features/chat/helper";',
    [helper]: 'export * from "@/lib/socket";',
    [legacyChat.socket]: "export function createSocket() {}",
  });

  expect(violations).toHaveLength(2);
  expect(violations.find(({ from }) => from === `src/${legacyChat.protocol}`)).toMatchObject({
    to: `src/${helper}`,
    rule: { severity: "error", name: "layer-dependency-direction-chat-protocol" },
  });
  expect(violations.find(({ from }) => from === `src/${helper}`)).toMatchObject({
    to: `src/${legacyChat.socket}`,
    rule: { severity: "error", name: "layer-dependency-direction-chat-unclassified" },
  });
});

it.each([
  ["legacy to legacy", legacyChat, legacyChat],
  ["legacy to moved", legacyChat, movedChat],
  ["moved to legacy", movedChat, legacyChat],
  ["moved to moved", movedChat, movedChat],
] as const)("enforces Chat layer direction from %s paths without a cycle", (_, from, to) => {
  const at = (file: string) => `@/${file.replace(/\.tsx?$/, "")}`;
  const violations = cruiseSources({
    [from.protocol]: `export type { ChatRoom } from "${at(to.ui)}";`,
    [to.ui]: `export { useChatRoom as ChatRoom } from "${at(from.hook)}";
export { createSocket } from "${at(to.socket)}";`,
    [from.hook]: `export { createSocket as useChatRoom } from "${at(to.socket)}";`,
    [to.socket]: "export function createSocket() {}",
  });

  expect(violations).toHaveLength(2);
  for (const [layer, source, target] of [
    ["protocol", from.protocol, to.ui],
    ["ui", to.ui, to.socket],
  ]) {
    const violation = violations.find(({ from }) => from === `src/${source}`);
    expect(violation).toMatchObject({
      to: `src/${target}`,
      rule: { severity: "error", name: `layer-dependency-direction-chat-${layer}` },
    });
  }
});
