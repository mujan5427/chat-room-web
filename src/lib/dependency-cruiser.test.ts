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
import { join } from "node:path";
import type { ICruiseResult } from "dependency-cruiser";
import { expect, it } from "vitest";

it("allows Socket.IO type references and rejects runtime imports outside socket.ts", () => {
  const root = process.cwd();
  const fixture = mkdtempSync(join(tmpdir(), "dependency-cruiser-"));

  try {
    const socketPackage = join(fixture, "node_modules/socket.io-client");
    mkdirSync(socketPackage, { recursive: true });
    mkdirSync(join(fixture, "src/lib"), { recursive: true });
    symlinkSync(
      join(root, "node_modules/typescript"),
      join(fixture, "node_modules/typescript"),
      "junction",
    );
    writeFileSync(
      join(socketPackage, "package.json"),
      '{"name":"socket.io-client","main":"index.js"}',
    );
    writeFileSync(join(socketPackage, "index.js"), "export const io = () => ({});");
    for (const file of [".dependency-cruiser.cjs", "tsconfig.json"]) {
      copyFileSync(join(root, file), join(fixture, file));
    }

    const query = 'export type SocketType = import("socket.io-client").Socket;';
    const dynamic = 'export const loadSocket = () => import("socket.io-client");';
    const typeImportEquals = 'import type socket = require("socket.io-client");';
    const runtimeImports = {
      "mixed.ts": 'import { io, type Socket } from "socket.io-client";',
      "default-and-type.ts": 'import client, { type Socket } from "socket.io-client";',
      "dynamic.ts": dynamic,
      "query-and-dynamic.ts": `${query}\n${dynamic}`,
      "runtime-import-equals.cts": 'import socket = require("socket.io-client");',
      "type-import-equals-and-require.cts": `${typeImportEquals}\nrequire("socket.io-client");`,
    };
    const sources = {
      ...runtimeImports,
      "type-only.ts": 'import type { Socket } from "socket.io-client";',
      "inline-type.ts": 'import { type Socket } from "socket.io-client";',
      "type-query.ts": query,
      "type-import-equals.cts": typeImportEquals,
      "lib/socket.ts": `${query}\n${dynamic}`,
      "socket.test.ts": dynamic,
    };
    for (const [file, code] of Object.entries(sources)) {
      writeFileSync(join(fixture, "src", file), code);
    }

    const result = spawnSync(
      process.execPath,
      [
        join(root, "node_modules/dependency-cruiser/bin/dependency-cruiser.mjs"),
        "--config", ".dependency-cruiser.cjs", "--output-type", "json", "src/",
      ],
      { cwd: fixture, encoding: "utf8", timeout: 15_000 },
    );

    expect(result.error).toBeUndefined();
    expect(result.stderr).toBe("");
    const { summary } = JSON.parse(result.stdout) as ICruiseResult;
    expect(summary.violations.map(({ from }) => from).sort()).toEqual(
      Object.keys(runtimeImports).map((file) => `src/${file}`).sort(),
    );
    for (const violation of summary.violations) {
      expect(violation).toMatchObject({
        to: "node_modules/socket.io-client/index.js",
        rule: { severity: "error" },
      });
      expect(violation.rule.name).toMatch(/^no-forbidden-imports-socket-io-client/);
    }
  } finally {
    rmSync(fixture, { recursive: true, force: true });
  }
});
