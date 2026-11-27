import { execFileSync, spawnSync } from "node:child_process";
import {
  copyFileSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterEach, beforeEach, expect, it } from "vitest";

const trackedFiles = [
  ".dependency-cruiser.cjs",
  ".husky/pre-commit",
  ".protected-paths",
  "package.json",
  "scripts/check-protected.sh",
  "scripts/dependency-paths.cjs",
  "scripts/lint-deps.mjs",
  "tsconfig.json",
];
const source = "src/probe.ts";
const clean = "export const probe = 1;\n";
const violation = 'export { default as probe } from "axios";\n';

let fixture: string;
let repo: string;
let temp: string;

function write(file: string, content: string) {
  writeFileSync(join(repo, file), content);
}

function git(args: string[], env = process.env) {
  return execFileSync("git", args, { cwd: repo, env, encoding: "utf8" });
}

function runHook(env = process.env) {
  const result = spawnSync("sh", [".husky/pre-commit"], {
    cwd: repo,
    env: { ...env, TMPDIR: temp },
    encoding: "utf8",
    timeout: 15_000,
  });
  expect(result.error).toBeUndefined();
  expect(readdirSync(temp).filter((entry) => entry.startsWith("chat-room-deps."))).toEqual([]);
  return result;
}

beforeEach(() => {
  const root = process.cwd();
  fixture = mkdtempSync(join(tmpdir(), "pre-commit-"));
  repo = join(fixture, "work tree");
  temp = join(fixture, "snapshot temp");
  mkdirSync(temp);
  mkdirSync(join(repo, "src"), { recursive: true });
  git(["init", "--quiet"]);

  for (const file of trackedFiles) {
    const target = join(repo, file);
    mkdirSync(dirname(target), { recursive: true });
    copyFileSync(join(root, file), target);
  }
  symlinkSync(join(root, "node_modules"), join(repo, "node_modules"), "junction");
  write(source, clean);
  git(["add", "--", ...trackedFiles, source]);
});

afterEach(() => {
  rmSync(fixture, { recursive: true, force: true });
});

it("blocks a staged dependency violation despite an unstaged fix and respects the active index", () => {
  const defaultIndex = join(repo, ".git/index");
  const alternateIndex = join(fixture, "alternate index");
  copyFileSync(defaultIndex, alternateIndex);
  const env = { ...process.env, GIT_INDEX_FILE: alternateIndex };
  write(source, violation);
  git(["add", "--", source], env);
  write(source, clean);

  const indexBefore = readFileSync(alternateIndex);
  const result = runHook(env);

  expect(result.status).not.toBe(0);
  expect(`${result.stdout}\n${result.stderr}`).toMatch(
    /no-forbidden-imports-axios: src\/probe\.ts → node_modules\/axios\//,
  );
  expect(readFileSync(alternateIndex)).toEqual(indexBefore);
  expect(git(["show", `:${source}`], env)).toBe(violation);
  expect(git(["show", `:${source}`])).toBe(clean);
  expect(readFileSync(join(repo, source), "utf8")).toBe(clean);
});

it("uses staged source and configuration and leaves unstaged and intent-to-add files in place", () => {
  const config = ".dependency-cruiser.cjs";
  const stagedConfig = readFileSync(join(repo, config), "utf8") + `
if (process.getBuiltinModule("node:fs").existsSync(__dirname + "/src/intent.ts")) {
  throw new Error("Intent-to-add file is not part of the commit");
}
`;
  write(config, stagedConfig);
  git(["add", "--", config]);
  write(source, violation);
  write("src/intent.ts", violation);
  git(["add", "-N", "--", "src/intent.ts"]);
  write("src/untracked.ts", violation);
  write(config, 'throw new Error("Unstaged config");\n');
  write("package.json", "invalid unstaged package manifest\n");

  const indexBefore = readFileSync(join(repo, ".git/index"));
  const result = runHook();

  expect(result.status, `${result.stdout}\n${result.stderr}`).toBe(0);
  expect(result.stdout).toContain("no dependency violations found");
  expect(readFileSync(join(repo, ".git/index"))).toEqual(indexBefore);
  for (const file of [source, "src/intent.ts", "src/untracked.ts"]) {
    expect(readFileSync(join(repo, file), "utf8")).toBe(violation);
  }
  expect(readFileSync(join(repo, config), "utf8")).toContain("Unstaged config");
  expect(readFileSync(join(repo, "package.json"), "utf8")).toContain("invalid unstaged");
});

it("checks protected paths before running dependency analysis", () => {
  write("README.md", "protected\n");
  git(["add", "--", "README.md"]);
  const result = runHook();

  expect(result.status).not.toBe(0);
  expect(result.stderr).toContain("Protected path /README.md");
  expect(result.stdout).not.toContain("lint:deps");
});
