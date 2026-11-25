import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { PassThrough } from "node:stream";
import { describe, expect, it } from "vitest";
import { analyzeCommits } from "@semantic-release/commit-analyzer";
import { generateNotes } from "@semantic-release/release-notes-generator";
import { prepare, publish } from "@semantic-release/npm";

const config = JSON.parse(
  await readFile(new URL("../.releaserc.json", import.meta.url), "utf8"),
);
const pluginOptions = (name) => config.plugins.find(([plugin]) => plugin === name)[1];
const logger = { log() {} };

describe("release commit conventions", () => {
  it.each([
    ["fix(chat): reconnect after timeout", "patch"],
    ["feat(chat): add message reactions", "minor"],
    ["feat(chat)!: require a room identifier", "major"],
    ["fix(api): change response format\n\nBREAKING CHANGE: messages now require an id", "major"],
    ["docs(readme): clarify local setup", null],
    ["chore(deps): update tooling", null],
  ])("analyzes %s as %s", async (message, expected) => {
    const result = await analyzeCommits(
      pluginOptions("@semantic-release/commit-analyzer"),
      { cwd: process.cwd(), commits: [{ hash: "abc1234", message }], logger },
    );
    expect(result).toBe(expected);
  });

  it("uses the highest release type across the unreleased commits", async () => {
    const result = await analyzeCommits(
      pluginOptions("@semantic-release/commit-analyzer"),
      {
        cwd: process.cwd(),
        commits: [
          { hash: "abc1234", message: "fix(chat): handle disconnect" },
          { hash: "def5678", message: "feat(chat): support reactions" },
        ],
        logger,
      },
    );
    expect(result).toBe("minor");
  });

  it("generates release notes from the same commit convention", async () => {
    const notes = await generateNotes(
      pluginOptions("@semantic-release/release-notes-generator"),
      {
        cwd: process.cwd(),
        options: { repositoryUrl: "https://github.com/mujan5427/chat-room-web.git" },
        commits: [{ hash: "abc1234", message: "feat(chat): support reactions" }],
        lastRelease: { version: "1.0.0", gitTag: "v1.0.0" },
        nextRelease: { version: "1.1.0", gitTag: "v1.1.0" },
        logger,
      },
    );
    expect(notes).toContain("1.1.0");
    expect(notes).toContain("support reactions");
  });

  it("updates package versions through semantic-release without publishing to npm", async () => {
    const cwd = await mkdtemp(join(tmpdir(), "awa-113-release-"));
    const stdout = new PassThrough();
    const stderr = new PassThrough();
    stdout.resume();
    stderr.resume();
    try {
      await writeFile(join(cwd, "package.json"), JSON.stringify({
        name: "chat-room-web", version: "0.1.0", private: true,
      }));
      await writeFile(join(cwd, "package-lock.json"), JSON.stringify({
        name: "chat-room-web", version: "0.1.0", lockfileVersion: 3,
        packages: { "": { name: "chat-room-web", version: "0.1.0" } },
      }));
      const context = {
        cwd, env: process.env, stdout, stderr, logger,
        nextRelease: { version: "1.2.3" },
      };
      const options = pluginOptions("@semantic-release/npm");
      await prepare(options, context);
      const pkg = JSON.parse(await readFile(join(cwd, "package.json"), "utf8"));
      const lock = JSON.parse(await readFile(join(cwd, "package-lock.json"), "utf8"));
      expect(pkg.version).toBe("1.2.3");
      expect(lock.version).toBe("1.2.3");
      expect(lock.packages[""].version).toBe("1.2.3");
      expect(await publish(options, context)).toBe(false);
    } finally {
      stdout.destroy();
      stderr.destroy();
      await rm(cwd, { recursive: true, force: true });
    }
  });
});
