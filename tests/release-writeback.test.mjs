import { execFile } from "node:child_process";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { PassThrough } from "node:stream";
import { promisify } from "node:util";
import semanticRelease from "semantic-release";
import { expect, it } from "vitest";

const exec = promisify(execFile);
const config = JSON.parse(await readFile(new URL("../.releaserc.json", import.meta.url), "utf8"));

it("pushes matching version files before tagging the release commit", async () => {
  const root = await mkdtemp(join(tmpdir(), "awa-115-writeback-"));
  const cwd = join(root, "work");
  const remote = join(root, "remote.git");
  const output = new PassThrough();
  output.resume();
  const env = {
    // Isolate the fixture from CI branch detection and production credentials.
    PATH: process.env.PATH,
    HOME: process.env.HOME,
    npm_config_cache: join(root, "npm-cache"),
    GIT_AUTHOR_NAME: "Release test", GIT_AUTHOR_EMAIL: "release@example.com",
    GIT_COMMITTER_NAME: "Release test", GIT_COMMITTER_EMAIL: "release@example.com",
  };
  const git = async (...args) => (await exec("git", args, { cwd, env })).stdout.trim();
  try {
    await exec("git", ["init", "--bare", remote]);
    await exec("git", ["init", "-b", "master", cwd]);
    await git("remote", "add", "origin", remote);
    await writeFile(join(cwd, "package.json"), JSON.stringify({ name: "release-test", version: "1.0.0", private: true }));
    await writeFile(join(cwd, "package-lock.json"), JSON.stringify({
      name: "release-test", version: "1.0.0", lockfileVersion: 3,
      packages: { "": { name: "release-test", version: "1.0.0" } },
    }));
    await git("add", ".");
    await git("commit", "-m", "chore: initial release");
    await git("tag", "1.0.0");
    await git("push", "origin", "master", "--tags");
    await writeFile(join(cwd, "feature.txt"), "new feature\n");
    await git("add", "feature.txt");
    await git("commit", "-m", "feat(chat): support reactions");
    await git("push", "origin", "master");
    await writeFile(join(cwd, "unrelated.txt"), "do not commit\n");

    // Exercise the real release engine and package/Git plugins against a local
    // remote. GitHub publication is intentionally excluded from this offline test.
    const result = await semanticRelease({
      ...config, ci: false, repositoryUrl: remote,
      plugins: config.plugins.filter(([name]) => ![
        "@semantic-release/github", "@semantic-release/release-notes-generator",
      ].includes(name)),
    }, { cwd, env, stdout: output, stderr: output });

    expect(result.nextRelease.version).toBe("1.1.0");
    expect(result.nextRelease.gitTag).toBe("1.1.0");
    const head = await git("rev-parse", "HEAD");
    expect(await git("rev-parse", "1.1.0")).toBe(head);
    expect(await git("ls-remote", "origin", "refs/heads/master")).toContain(head);
    expect(await git("ls-remote", "origin", "refs/tags/1.1.0")).toContain(head);
    expect(await git("log", "-1", "--format=%s")).toBe("chore(release): 1.1.0 [skip ci]");
    expect((await git("diff-tree", "--no-commit-id", "--name-only", "-r", "HEAD")).split("\n"))
      .toEqual(["package-lock.json", "package.json"]);
    const pkg = JSON.parse(await git("show", "1.1.0:package.json"));
    const lock = JSON.parse(await git("show", "1.1.0:package-lock.json"));
    expect(pkg.version).toBe("1.1.0");
    expect(lock.version).toBe(pkg.version);
    expect(lock.packages[""].version).toBe(pkg.version);
    expect(await git("status", "--short")).toBe("?? unrelated.txt");
  } finally {
    output.destroy();
    await rm(root, { recursive: true, force: true });
  }
}, 20000);
