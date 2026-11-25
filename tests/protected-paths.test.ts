import { spawnSync } from "node:child_process";
import { copyFileSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, beforeEach, expect, it } from "vitest";

const project = fileURLToPath(new URL("../", import.meta.url));
let root: string;
const env = {
  NODE_ENV: "test" as const,
  PATH: process.env.PATH,
  HOME: process.env.HOME,
  GIT_AUTHOR_NAME: "Hook test",
  GIT_AUTHOR_EMAIL: "hook@example.com",
  GIT_COMMITTER_NAME: "Hook test",
  GIT_COMMITTER_EMAIL: "hook@example.com",
};

function run(command: string, args: string[], cwd = root) {
  return spawnSync(command, args, { cwd, env, encoding: "utf8" });
}

function git(...args: string[]) {
  const result = run("git", args);
  expect(result.status, result.stderr).toBe(0);
  return result.stdout.trim();
}

function write(path: string, content = "changed\n") {
  writeFileSync(join(root, path), content);
}

function check(cwd = root) {
  return run("sh", [join(root, "scripts/check-protected.sh")], cwd);
}

function expectBlocked(path: string) {
  const result = check();
  expect(result.status).toBe(1);
  expect(result.stderr).toContain(`Protected path /${path}:`);
  expect(result.stderr).toContain("Commit blocked");
}

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), "awa119-protected-"));
  git("init", "-b", "master");
  // Keep the fixture's hooks separate from any user-level Git configuration.
  git("config", "core.hooksPath", ".husky/_");
  mkdirSync(join(root, "scripts"));
  mkdirSync(join(root, ".husky"));
  for (const path of [".protected-paths", "scripts/check-protected.sh", ".husky/pre-commit"]) {
    copyFileSync(join(project, path), join(root, path));
  }
  write(".gitignore", "# fixture ignore rules\n");
  for (const path of [".nvmrc", "AGENTS.md", "normal.txt"]) {
    write(path, `${path}\n`);
  }
  git("add", ".");
  git("commit", "-m", "chore: fixture");
  const install = run(process.execPath, [join(project, "node_modules/husky/bin.js")]);
  expect(install.status, install.stderr).toBe(0);
  expect(git("config", "core.hooksPath")).toBe(".husky/_");
});

afterEach(() => rmSync(root, { recursive: true, force: true }));

it("blocks adding the root README on an initial commit", () => {
  git("update-ref", "-d", "HEAD");
  write("README.md");
  git("add", "README.md");
  expectBlocked("README.md");
});

it("blocks adding the root README", () => {
  write("README.md");
  git("add", "README.md");
  expectBlocked("README.md");
});

it.each([".gitignore", ".nvmrc", "AGENTS.md"])("blocks staged changes to %s", (path) => {
  write(path);
  git("add", path);
  expectBlocked(path);
});

it.each([".gitignore", ".nvmrc", "AGENTS.md"])("blocks deletion of %s", (path) => {
  git("rm", path);
  expectBlocked(path);
});

it.each([".gitignore", ".nvmrc", "AGENTS.md"])("blocks mode changes to %s", (path) => {
  git("update-index", "--chmod=+x", path);
  expectBlocked(path);
});

it("blocks renaming a protected source, even to an unusual filename", () => {
  git("mv", "AGENTS.md", "renamed with spaces\nand newline.md");
  expectBlocked("AGENTS.md");
});

it("blocks renaming another file to a protected target", () => {
  git("mv", "normal.txt", "README.md");
  expectBlocked("README.md");
});

it("reports every violating path and its configured reason", () => {
  write("README.md");
  write("AGENTS.md");
  git("add", "README.md", "AGENTS.md");
  const result = check();
  expect(result.status).toBe(1);
  expect(result.stderr).toContain("/README.md: Root README.md must not be added or changed.");
  expect(result.stderr).toContain("/AGENTS.md: Changes to the root AGENTS.md are prohibited.");
});

it("allows unstaged protected edits and an untracked README", () => {
  write("AGENTS.md");
  write("README.md");
  write("normal.txt");
  git("add", "normal.txt");
  expect(check().status).toBe(0);
});

it("blocks staged edits even when the working copy has been restored", () => {
  write("AGENTS.md");
  git("add", "AGENTS.md");
  write("AGENTS.md", "AGENTS.md\n");
  expectBlocked("AGENTS.md");
});

it("uses staged rules rather than unstaged rule edits", () => {
  write(".protected-paths", "# unstaged removal of all rules\n");
  write("AGENTS.md");
  git("add", "AGENTS.md");
  expectBlocked("AGENTS.md");
});

it("allows namesakes in subdirectories and works from a subdirectory", () => {
  mkdirSync(join(root, "docs"));
  for (const path of ["README.md", "AGENTS.md", ".gitignore", ".nvmrc"]) {
    write(`docs/${path}`);
  }
  git("add", "docs");
  expect(check(join(root, "docs")).status).toBe(0);
  write("AGENTS.md");
  git("add", "AGENTS.md");
  expect(check(join(root, "docs")).status).toBe(1);
});

it("allows an empty staging area", () => {
  expect(check().status).toBe(0);
});

it("blocks an actual commit through the installed Husky hook", () => {
  const before = git("rev-parse", "HEAD");
  write("AGENTS.md");
  git("add", "AGENTS.md");
  const commit = run("git", ["commit", "-m", "test: prohibited change"]);
  expect(commit.status).not.toBe(0);
  expect(commit.stderr + commit.stdout).toContain("Protected path /AGENTS.md:");
  expect(git("rev-parse", "HEAD")).toBe(before);
});

it("allows an actual ordinary commit through the installed Husky hook", () => {
  write("normal.txt");
  git("add", "normal.txt");
  git("commit", "-m", "test: allowed change");
  expect(git("log", "-1", "--format=%s")).toBe("test: allowed change");
});
