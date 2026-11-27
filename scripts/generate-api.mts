import { mkdir, mkdtemp, rename, rm } from "node:fs/promises";
import { join, resolve } from "node:path";
import { generate, type Options } from "orval";
const { default: config } = await import(
  new URL("../orval.config.mts", import.meta.url).href
) as { default: { client: Options; schemas: Options } };

const root = process.cwd();
const parent = resolve(root, "src/generated");
await mkdir(parent, { recursive: true });
const stage = await mkdtemp(join(parent, ".api-"));
const destination = join(parent, "api");
const backup = join(stage, "previous");
let backedUp = false;

try {
  // Fetch once so both generators consume the same live contract.
  const response = await fetch(config.client.input as string, {
    signal: AbortSignal.timeout(90_000),
  });
  if (!response.ok) throw new Error(`OpenAPI download failed with HTTP ${response.status}`);
  const document: unknown = await response.json();
  if (!document || typeof document !== "object" || !("paths" in document)) {
    throw new Error("OpenAPI response is missing paths");
  }

  for (const project of Object.values(config)) {
    const options = project as Options;
    const output = options.output as Exclude<Options["output"], string | undefined>;
    await generate({
      ...options,
      input: { target: document },
      output: {
        ...output,
        target: join(stage, output.client === "zod" ? "schemas.ts" : "client.ts"),
        schemas: output.client === "zod" ? undefined : join(stage, "models"),
      },
    });
  }

  try {
    await rename(destination, backup);
    backedUp = true;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
  }
  try {
    await rename(stage, destination);
  } catch (error) {
    if (backedUp) await rename(backup, destination);
    throw error;
  }
  await rm(join(destination, "previous"), { recursive: true, force: true });
} catch (error) {
  console.error("API generation failed. Previous generated files were preserved.", error);
  process.exitCode = 1;
} finally {
  await rm(stage, { recursive: true, force: true });
}
