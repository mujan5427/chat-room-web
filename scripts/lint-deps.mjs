import { parseArgs } from "node:util";
import { cruise, format } from "dependency-cruiser";
import extractDepCruiseOptions from "dependency-cruiser/config-utl/extract-depcruise-options";
import extractTSConfig from "dependency-cruiser/config-utl/extract-ts-config";
import paths from "./dependency-paths.cjs";

const sourcePath = new RegExp(paths.production.path);
const excludedPath = new RegExp(`${paths.production.pathNot}|${paths.nodeModules}`);
const cycleRule = { name: "no-circular-dependencies", severity: "error" };

function productionGraph(modules) {
  const sources = modules.filter(
    ({ source }) => sourcePath.test(source) && !excludedPath.test(source),
  );
  const sourceNames = new Set(sources.map(({ source }) => source));

  return new Map(sources.map(({ source, dependencies }) => {
    const edges = dependencies.filter(
      ({ resolved, couldNotResolve }) => !couldNotResolve && sourceNames.has(resolved),
    );
    return [source, edges];
  }));
}

function addCycleViolations(result) {
  const graph = productionGraph(result.modules);
  const visited = new Set();
  const active = new Map();
  const path = [];
  let hasCycle = false;

  function visit(name, dependencyTypes = []) {
    visited.add(name);
    active.set(name, path.length);
    path.push({ name, dependencyTypes });

    for (const dependency of graph.get(name)) {
      const target = dependency.resolved;
      const cycleStart = active.get(target);
      if (cycleStart !== undefined) {
        hasCycle = true;
        // Format the back edge and the rest of the cycle using the standard reporter.
        dependency.circular = true;
        dependency.cycle = [
          { name: target, dependencyTypes: dependency.dependencyTypes },
          ...path.slice(cycleStart + 1),
        ];
        dependency.valid = false;
        dependency.rules = [...(dependency.rules ?? []), cycleRule];
      } else if (!visited.has(target)) {
        visit(target, dependency.dependencyTypes);
      }
    }

    path.pop();
    active.delete(name);
  }

  for (const source of graph.keys()) {
    if (!visited.has(source)) visit(source);
  }

  // Register the cycle rule for reporting only, after validating the full graph.
  result.summary.ruleSetUsed.forbidden.push({
    ...cycleRule,
    from: paths.production,
    to: { ...paths.production, circular: true },
  });
  return hasCycle;
}

const { values } = parseArgs({
  options: { "output-type": { type: "string", short: "T", default: "err" } },
});
const options = await extractDepCruiseOptions("./.dependency-cruiser.cjs");
const tsConfig = extractTSConfig(options.tsConfig.fileName);
const { output: result } = await cruise(
  ["src/"],
  { ...options, skipAnalysisNotInRules: true },
  undefined,
  { tsConfig },
);

const hasCycle = addCycleViolations(result);
const { output, exitCode } = await format(result, {
  outputType: values["output-type"],
  ruleSet: result.summary.ruleSetUsed,
});
process.stdout.write(output);
process.exitCode = Number(Boolean(exitCode || result.summary.advisedExitCode || hasCycle));
