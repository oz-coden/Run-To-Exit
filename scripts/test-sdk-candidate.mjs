import { copyFileSync, mkdirSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";

// Only the development archives are local. The lock verifies their integrity
// during npm ci, along with the registry releases they depend on.
const project = resolve(import.meta.dirname, "..");
const sdk = resolve(process.argv[2] ?? ".engine", "test-results/packages");
const manifest = JSON.parse(readFileSync(join(project, "package.json"), "utf8"));
mkdirSync(join(project, ".sdk"), { recursive: true });
for (const [name, version] of Object.entries(manifest.dependencies)) {
  if (!version.startsWith("file:.sdk/")) continue;
  const filename = version.slice("file:.sdk/".length);
  const metadata = join(sdk, name.split("/")[1] + "-pack.json");
  const [pack] = JSON.parse(readFileSync(metadata, "utf8"));
  if (pack.name !== name || pack.filename !== filename)
    throw new Error("Unexpected SDK archive for " + name);
  copyFileSync(join(sdk, filename), join(project, ".sdk", filename));
  console.log(name, pack.version);
}
