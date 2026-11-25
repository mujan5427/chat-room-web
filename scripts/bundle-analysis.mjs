import { execFileSync } from "node:child_process";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { isAbsolute, relative, resolve, sep } from "node:path";
import { pathToFileURL } from "node:url";
import { gzipSync } from "node:zlib";
import { z } from "zod";

const bytes = z.number().int().nonnegative().safe();
const routeName = z.string().startsWith("/");
const routeStats = z.array(z.object({
  route: routeName,
  firstLoadUncompressedJsBytes: bytes,
  firstLoadChunkPaths: z.array(z.string().min(1)),
})).min(1);
const sizesSchema = z.object({
  version: z.literal(1),
  routes: z.array(z.object({ route: routeName, uncompressedBytes: bytes, gzipBytes: bytes })).min(1),
});
const budgetsSchema = z.object({
  version: z.literal(1),
  routes: z.record(z.string().startsWith("/"), bytes.positive().nullable()),
});

function uniqueRoutes(routes) {
  if (new Set(routes.map(({ route }) => route)).size !== routes.length) {
    throw new Error("Duplicate routes in bundle data");
  }
  return routes;
}

export async function measureBundles(root, rawStats) {
  const rows = uniqueRoutes(routeStats.parse(rawStats));
  const cache = new Map();
  const staticDir = resolve(root, ".next/static");
  const routes = [];
  for (const row of rows) {
    let uncompressedBytes = 0;
    let gzipBytes = 0;
    for (const chunk of new Set(row.firstLoadChunkPaths)) {
      const file = resolve(root, chunk);
      const local = relative(staticDir, file);
      if (isAbsolute(chunk) || local.startsWith(`..${sep}`) || local === ".." || isAbsolute(local) || !file.endsWith(".js")) {
        throw new Error(`Invalid client JS chunk path: ${chunk}`);
      }
      if (!cache.has(file)) {
        const content = await readFile(file);
        cache.set(file, { bytes: content.length, gzip: gzipSync(content).length });
      }
      const size = cache.get(file);
      uncompressedBytes += size.bytes;
      gzipBytes += size.gzip;
    }
    if (uncompressedBytes !== row.firstLoadUncompressedJsBytes) {
      throw new Error(`First Load JS size mismatch for ${row.route}: expected ${row.firstLoadUncompressedJsBytes}, measured ${uncompressedBytes}`);
    }
    routes.push({ route: row.route, uncompressedBytes, gzipBytes });
  }
  return { version: 1, routes };
}

export function budgetStatus(current, limit) {
  if (limit === null) return { limit: null, usage: null, status: "⚪ 未設定" };
  const usage = current / limit;
  return { limit, usage, status: usage > 1 ? "❌ 超過上限" : usage >= 0.9 ? "⚠️ 接近上限" : "✅ 低於上限 90%" };
}

export function compareBundles(sizes, rawBudgets, baseline = null) {
  const budgets = budgetsSchema.parse(rawBudgets);
  const master = new Map(baseline?.routes.map((row) => [row.route, row]) ?? []);
  return sizes.routes.map((row) => ({
    ...row,
    deltaBytes: master.has(row.route) ? row.uncompressedBytes - master.get(row.route).uncompressedBytes : null,
    budget: budgetStatus(row.uncompressedBytes, budgets.routes[row.route] ?? null),
  }));
}

export function summarizeKnip(raw) {
  const report = z.object({ issues: z.array(z.object({ file: z.string() }).catchall(z.array(z.unknown()))) }).parse(raw);
  const categories = new Map([['files', []], ['dependencies', []], ['devDependencies', []], ['exports', []]]);
  const names = (item) => {
    if (Array.isArray(item)) return item.map(names).join(", ");
    return z.object({ name: z.string() }).parse(item).name;
  };
  for (const issue of report.issues) {
    for (const [category, items] of Object.entries(issue)) {
      if (category === "file" || category === "owners") continue;
      if (!categories.has(category) && items.length) categories.set(category, []);
      for (const item of items) categories.get(category).push(`${issue.file}: ${names(item)}`);
    }
  }
  return [...categories].map(([category, items]) => ({ category, count: items.length, items }));
}

const cell = (value) => String(value).replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;").replaceAll("|", "&#124;").replaceAll("`", "&#96;").replaceAll(/\r?\n/g, " ");
const size = (value) => `${(value / 1024).toFixed(2)} KiB`;

export function renderReport(report) {
  const lines = [
    "<!-- awa-bundle-analysis -->",
    "## Bundle Analysis",
    "僅供參考：套件發現與預算狀態不阻擋合併。差異以未壓縮 First Load JS 計算，gzip 為各獨立 JS chunk 壓縮後的總和。",
    "### Bundle Size",
    "| 路由 | 未壓縮 | gzip | 與 master 相比 |",
    "| --- | ---: | ---: | ---: |",
    ...report.routes.map((row) => `| ${cell(row.route)} | ${size(row.uncompressedBytes)} | ${size(row.gzipBytes)} | ${row.deltaBytes === null ? "–" : `${row.deltaBytes >= 0 ? "+" : "−"}${size(Math.abs(row.deltaBytes))}`} |`),
    "", "### Knip",
    "| 類別 | 數量 | 項目 |", "| --- | ---: | --- |",
    ...report.knip.map((row) => `| ${cell(row.category)} | ${row.count} | ${row.items.slice(0, 10).map((item) => cell(item).slice(0, 160)).join("<br>") || "–"}${row.count > 10 ? "<br>…完整清單見 artifact" : ""} |`),
    "", "### Budget",
    "| 路由 | 目前 | 上限 | 使用率 | 狀態 |", "| --- | ---: | ---: | ---: | --- |",
    ...report.routes.map((row) => `| ${cell(row.route)} | ${size(row.uncompressedBytes)} | ${row.budget.limit === null ? "未設定" : size(row.budget.limit)} | ${row.budget.usage === null ? "–" : `${(row.budget.usage * 100).toFixed(1)}%`} | ${row.budget.status} |`),
    "", "完整 Knip 清單與原始數字請見本次 workflow 的 `bundle-analysis` artifact。",
  ];
  return `${lines.join("\n")}\n`;
}

export async function readBaseline(path, warn = console.warn) {
  try {
    const baseline = sizesSchema.parse(JSON.parse(await readFile(path, "utf8")));
    uniqueRoutes(baseline.routes);
    return baseline;
  } catch (error) {
    warn(`No usable master baseline; showing – for differences: ${error.message}`);
    return null;
  }
}

export function runKnip(root) {
  // Findings are informational; Knip still exits nonzero on execution/config errors.
  const output = execFileSync(process.execPath, [resolve(root, "node_modules/knip/bin/knip.js"), "--reporter", "json", "--no-exit-code"], {
    cwd: root, encoding: "utf8", maxBuffer: 64 * 1024 * 1024,
  });
  return JSON.parse(output);
}

export async function analyze(mode, root = process.cwd()) {
  if (!["baseline", "report"].includes(mode)) throw new Error("Usage: node scripts/bundle-analysis.mjs baseline|report");
  const diagnostics = resolve(root, ".next/diagnostics");
  const stats = JSON.parse(await readFile(resolve(diagnostics, "route-bundle-stats.json"), "utf8"));
  const sizes = await measureBundles(root, stats);
  if (mode === "baseline") {
    await writeFile(resolve(diagnostics, "bundle-baseline.json"), `${JSON.stringify(sizes, null, 2)}\n`);
    return;
  }
  const output = resolve(diagnostics, "bundle-analysis");
  await mkdir(output, { recursive: true });
  const knip = runKnip(root);
  await writeFile(resolve(output, "knip.json"), `${JSON.stringify(knip, null, 2)}\n`);
  const baseline = await readBaseline(resolve(root, ".next/baseline/bundle-baseline.json"));
  const budgets = JSON.parse(await readFile(resolve(root, "bundle-budgets.json"), "utf8"));
  const report = { version: 1, routes: compareBundles(sizes, budgets, baseline), knip: summarizeKnip(knip) };
  await writeFile(resolve(output, "route-bundle-stats.json"), `${JSON.stringify(stats, null, 2)}\n`);
  await writeFile(resolve(output, "bundle-report.json"), `${JSON.stringify(report, null, 2)}\n`);
  await writeFile(resolve(output, "summary.md"), renderReport(report));
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  await analyze(process.argv[2]);
}
