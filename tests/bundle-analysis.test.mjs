import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { gzipSync } from "node:zlib";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { analyze, budgetStatus, compareBundles, measureBundles, readBaseline, renderReport, runKnip, summarizeKnip } from "../scripts/bundle-analysis.mjs";

let root;
const budgets = { version: 1, routes: {} };
const raw = [{ route: "/", firstLoadUncompressedJsBytes: 0, firstLoadChunkPaths: [] }];
beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), "awa121-bundle-"));
  await mkdir(join(root, ".next/diagnostics"), { recursive: true });
  await mkdir(join(root, ".next/static/chunks"), { recursive: true });
});
afterEach(async () => { await rm(root, { recursive: true, force: true }); });

describe("First Load JS measurement", () => {
  it("deduplicates shared chunks within each route and gzips files independently", async () => {
    const shared = Buffer.from("shared JavaScript\n".repeat(100));
    const page = Buffer.from("page JavaScript\n".repeat(70));
    await writeFile(join(root, ".next/static/chunks/shared.js"), shared);
    await writeFile(join(root, ".next/static/chunks/page.js"), page);
    const sizes = await measureBundles(root, [
      { route: "/", firstLoadUncompressedJsBytes: shared.length + page.length, firstLoadChunkPaths: [".next/static/chunks/shared.js", ".next/static/chunks/page.js", ".next/static/chunks/shared.js"] },
      { route: "/other", firstLoadUncompressedJsBytes: shared.length, firstLoadChunkPaths: [".next/static/chunks/shared.js"] },
    ]);
    expect(sizes.routes).toEqual([
      { route: "/", uncompressedBytes: shared.length + page.length, gzipBytes: gzipSync(shared).length + gzipSync(page).length },
      { route: "/other", uncompressedBytes: shared.length, gzipBytes: gzipSync(shared).length },
    ]);
  });

  it.each([{}, [], [{ route: "/" }], [{ ...raw[0], firstLoadUncompressedJsBytes: -1 }], [raw[0], raw[0]]])("rejects malformed or duplicate route data: %j", async (stats) => {
    await expect(measureBundles(root, stats)).rejects.toThrow();
  });

  it("fails on missing chunks rather than silently undercounting", async () => {
    await expect(measureBundles(root, [{ ...raw[0], firstLoadChunkPaths: [".next/static/chunks/missing.js"] }])).rejects.toThrow("ENOENT");
  });

  it("fails if measured sizes disagree with Next.js diagnostics", async () => {
    await expect(measureBundles(root, [{ ...raw[0], firstLoadUncompressedJsBytes: 1 }])).rejects.toThrow("size mismatch");
  });

  it.each(["../outside.js", "/tmp/outside.js", ".next/server/page.js", ".next/static/chunks/page.css"])("rejects non-client chunk paths: %s", async (chunk) => {
    await expect(measureBundles(root, [{ ...raw[0], firstLoadChunkPaths: [chunk] }])).rejects.toThrow("Invalid client JS chunk path");
  });

  it("fails for missing or invalid route-bundle-stats.json", async () => {
    await expect(analyze("baseline", root)).rejects.toThrow("ENOENT");
    await writeFile(join(root, ".next/diagnostics/route-bundle-stats.json"), "not JSON");
    await expect(analyze("baseline", root)).rejects.toThrow();
  });

  it("creates a baseline using only downloaded diagnostics and client chunks", async () => {
    await writeFile(join(root, ".next/diagnostics/route-bundle-stats.json"), JSON.stringify(raw));
    await analyze("baseline", root);
    expect(JSON.parse(await readFile(join(root, ".next/diagnostics/bundle-baseline.json"), "utf8"))).toEqual({
      version: 1, routes: [{ route: "/", uncompressedBytes: 0, gzipBytes: 0 }],
    });
  });
});

describe("baseline and budgets", () => {
  it("compares uncompressed bytes and leaves new routes without a delta", () => {
    const sizes = { version: 1, routes: [
      { route: "/", uncompressedBytes: 120, gzipBytes: 10 },
      { route: "/new", uncompressedBytes: 50, gzipBytes: 10 },
    ] };
    const baseline = { version: 1, routes: [{ route: "/", uncompressedBytes: 100, gzipBytes: 20 }] };
    expect(compareBundles(sizes, budgets, baseline).map((row) => row.deltaBytes)).toEqual([20, null]);
    expect(compareBundles(sizes, budgets).map((row) => row.deltaBytes)).toEqual([null, null]);
  });

  it.each([[89, "✅"], [90, "⚠️"], [100, "⚠️"], [101, "❌"]])("marks %i%% correctly without throwing", (current, status) => {
    expect(budgetStatus(current, 100).status).toContain(status);
  });

  it("marks unset budgets and rejects malformed budget configuration", () => {
    expect(budgetStatus(123, null)).toEqual({ limit: null, usage: null, status: "⚪ 未設定" });
    expect(() => compareBundles({ routes: [] }, { version: 1, routes: { "/": "100" } })).toThrow();
  });

  it("falls back for absent or invalid master baselines", async () => {
    const warn = vi.fn();
    const file = join(root, "baseline.json");
    expect(await readBaseline(file, warn)).toBeNull();
    await writeFile(file, "{}");
    expect(await readBaseline(file, warn)).toBeNull();
    expect(warn).toHaveBeenCalledTimes(2);
    await writeFile(file, JSON.stringify({ version: 1, routes: [{ route: "/", uncompressedBytes: 1, gzipBytes: 1 }] }));
    expect((await readBaseline(file, warn)).routes).toHaveLength(1);
  });
});

describe("Knip and report generation", () => {
  it("counts dependencies, files, exports, and other finding categories", () => {
    const result = summarizeKnip({ issues: [
      { file: "package.json", dependencies: [{ name: "unused" }], devDependencies: [], exports: [] },
      { file: "src/lib.ts", files: [{ name: "src/lib.ts" }], exports: [{ name: "unusedExport" }], types: [{ name: "UnusedType" }] },
    ] });
    expect(result.find((row) => row.category === "dependencies")).toEqual({ category: "dependencies", count: 1, items: ["package.json: unused"] });
    expect(result.find((row) => row.category === "exports").count).toBe(1);
    expect(result.find((row) => row.category === "files").count).toBe(1);
    expect(result.find((row) => row.category === "types").count).toBe(1);
    expect(() => summarizeKnip({})).toThrow();
  });

  it("does not swallow Knip execution errors", async () => {
    await mkdir(join(root, "node_modules/knip/bin"), { recursive: true });
    await writeFile(join(root, "node_modules/knip/bin/knip.js"), 'process.exit(2);');
    expect(() => runKnip(root)).toThrow();
  });

  it("writes all artifacts and succeeds despite Knip findings and an exceeded budget", async () => {
    await mkdir(join(root, "node_modules/knip/bin"), { recursive: true });
    const knip = { issues: [{ file: "package.json", dependencies: [{ name: "unused" }] }] };
    await writeFile(join(root, "node_modules/knip/bin/knip.js"), `console.log(${JSON.stringify(JSON.stringify(knip))});`);
    const content = "JavaScript";
    await writeFile(join(root, ".next/static/chunks/page.js"), content);
    await writeFile(join(root, ".next/diagnostics/route-bundle-stats.json"), JSON.stringify([
      { route: "/", firstLoadUncompressedJsBytes: content.length, firstLoadChunkPaths: [".next/static/chunks/page.js"] },
    ]));
    await writeFile(join(root, "bundle-budgets.json"), JSON.stringify({ version: 1, routes: { "/": 1 } }));
    await analyze("report", root);
    const output = join(root, ".next/diagnostics/bundle-analysis");
    expect(JSON.parse(await readFile(join(output, "knip.json"), "utf8"))).toEqual(knip);
    expect(JSON.parse(await readFile(join(output, "bundle-report.json"), "utf8")).routes[0].budget.status).toContain("❌");
    expect(await readFile(join(output, "summary.md"), "utf8")).toContain("package.json: unused");
    expect(JSON.parse(await readFile(join(output, "route-bundle-stats.json"), "utf8"))).toHaveLength(1);
  });

  it("produces exactly two tables with safe cells, missing deltas and unset budgets", () => {
    const routes = compareBundles({ routes: [{ route: "/x|<script>", uncompressedBytes: 2048, gzipBytes: 1024 }] }, budgets);
    const result = renderReport({ routes, knip: [{ category: "exports", count: 1, items: ["<b>|`export`"] }] });
    expect(result.startsWith("<!-- awa-bundle-analysis -->")).toBe(true);
    expect(result.match(/^\| ---/gm)).toHaveLength(2);
    expect(result.match(/^### .+$/gm)).toEqual(["### Bundle Size", "### Knip"]);
    expect(result).toContain("| 路由 | 未壓縮 | gzip | 與 master 相比 | 上限 | 使用率 | 狀態 |");
    expect(result).toContain("| --- | ---: | ---: | ---: | ---: | ---: | --- |");
    expect(result).toContain("| /x&#124;&lt;script&gt; | 2.00 KiB | 1.00 KiB | – | 未設定 | – | ⚪ 未設定 |");
    expect(result).toContain("| exports | 1 | &lt;b&gt;&#124;&#96;export&#96; |");
    expect(result).not.toContain("<script>");
    expect(result).toContain("&#124;");
  });

  it("renders one row per route with uncompressed budget usage and signed master deltas", () => {
    const sizes = { routes: [
      { route: "/below", uncompressedBytes: 89 * 1024, gzipBytes: 1024 },
      { route: "/near", uncompressedBytes: 90 * 1024, gzipBytes: 1024 },
      { route: "/limit", uncompressedBytes: 100 * 1024, gzipBytes: 1024 },
      { route: "/over", uncompressedBytes: 101 * 1024, gzipBytes: 1024 },
    ] };
    const limits = { version: 1, routes: Object.fromEntries(sizes.routes.map(({ route }) => [route, 100 * 1024])) };
    const baseline = { routes: sizes.routes.map((row) => ({ ...row, uncompressedBytes: 90 * 1024 })) };
    const result = renderReport({ routes: compareBundles(sizes, limits, baseline), knip: [] });
    expect(result.split("\n").filter((line) => line.startsWith("| /"))).toEqual([
      "| /below | 89.00 KiB | 1.00 KiB | −1.00 KiB | 100.00 KiB | 89.0% | ✅ 低於上限 90% |",
      "| /near | 90.00 KiB | 1.00 KiB | +0.00 KiB | 100.00 KiB | 90.0% | ⚠️ 接近上限 |",
      "| /limit | 100.00 KiB | 1.00 KiB | +10.00 KiB | 100.00 KiB | 100.0% | ⚠️ 接近上限 |",
      "| /over | 101.00 KiB | 1.00 KiB | +11.00 KiB | 100.00 KiB | 101.0% | ❌ 超過上限 |",
    ]);
  });
});
