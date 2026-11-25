import { mkdtemp, mkdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it, vi } from "vitest";
import findBaseline from "../.github/scripts/find-bundle-baseline.cjs";
import comment from "../.github/scripts/comment-bundle-analysis.cjs";

function fixture(pages = [[]], artifacts = []) {
  const context = { repo: { owner: "owner", repo: "repo" }, issue: { number: 12 }, payload: { pull_request: { head: { sha: "abc123" } } }, runId: 123, serverUrl: "https://github.com" };
  const core = { info: vi.fn(), warning: vi.fn(), setOutput: vi.fn() };
  const paginate = vi.fn().mockResolvedValue(artifacts);
  paginate.iterator = async function* () {
    for (const data of pages) yield { data };
  };
  const github = { paginate, rest: {
    pulls: { get: vi.fn().mockResolvedValue({ data: { head: { sha: "abc123" } } }) },
    actions: { listWorkflowRuns: vi.fn(), listWorkflowRunArtifacts: vi.fn() },
    issues: { listComments: vi.fn(), createComment: vi.fn(), updateComment: vi.fn() },
  } };
  return { github, context, core };
}

describe("master baseline discovery", () => {
  it("skips expired and missing artifacts and searches older successful runs", async () => {
    const args = fixture([[{ id: 3 }, { id: 2 }], [{ id: 1, head_sha: "abc" }]]);
    args.github.paginate.mockResolvedValueOnce([{ name: "bundle-baseline", expired: true }])
      .mockResolvedValueOnce([]).mockResolvedValueOnce([{ name: "bundle-baseline", expired: false }]);
    await findBaseline(args);
    expect(args.core.setOutput).toHaveBeenCalledWith("run-id", "1");
    expect(args.github.paginate).toHaveBeenCalledTimes(3);
  });

  it("continues without a baseline on API failure or when no successful runs exist", async () => {
    const empty = fixture();
    await findBaseline(empty);
    expect(empty.core.setOutput).not.toHaveBeenCalled();
    const failed = fixture([[{ id: 1 }]]);
    failed.github.paginate.mockRejectedValue(new Error("API unavailable"));
    await findBaseline(failed);
    expect(failed.core.warning).toHaveBeenCalledWith(expect.stringContaining("API unavailable"));
    expect(failed.core.setOutput).not.toHaveBeenCalled();
  });
});

describe("sticky PR comment", () => {
  it("does not overwrite newer results when an older build finishes late", async () => {
    const args = fixture();
    args.github.rest.pulls.get.mockResolvedValue({ data: { head: { sha: "newer-commit" } } });
    await comment(args);
    expect(args.github.rest.issues.createComment).not.toHaveBeenCalled();
    expect(args.github.rest.issues.updateComment).not.toHaveBeenCalled();
  });

  it("creates once, then updates the bot comment without touching user comments", async () => {
    const root = await mkdtemp(join(tmpdir(), "awa121-comment-"));
    try {
      const dir = join(root, ".next/diagnostics/bundle-analysis");
      await mkdir(dir, { recursive: true });
      await writeFile(join(dir, "summary.md"), "<!-- awa-bundle-analysis -->\nReport");
      const args = { ...fixture(), summaryPath: join(dir, "summary.md") };
      args.github.paginate.mockResolvedValue([{ id: 1, user: { type: "User" }, body: "<!-- awa-bundle-analysis --> user text" }]);
      await comment(args);
      expect(args.github.rest.issues.createComment).toHaveBeenCalledOnce();
      expect(args.github.rest.issues.updateComment).not.toHaveBeenCalled();
      expect(args.github.rest.issues.createComment.mock.calls[0][0].body).toContain("Commit: abc123");
      args.github.paginate.mockResolvedValue([{ id: 2, user: { type: "Bot" }, body: "<!-- awa-bundle-analysis --> old report" }]);
      await comment(args);
      expect(args.github.rest.issues.updateComment).toHaveBeenCalledWith(expect.objectContaining({ comment_id: 2, body: expect.stringContaining("Report") }));
      expect(args.github.rest.issues.createComment).toHaveBeenCalledOnce();
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });
});
