import { appendFile, cp, mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = dirname(dirname(fileURLToPath(import.meta.url)));
const selfTest = process.argv.includes("--selftest");
const dist = join(root, selfTest ? ".selftest" : "dist");

const entries = [
  "index.html",
  "styles.css",
  "app.js",
  "src",
  "manifest.webmanifest",
  "sw.js",
  "icons",
  "vendor",
];

await rm(dist, { recursive: true, force: true });
await mkdir(dist, { recursive: true });

for (const entry of entries) {
  await cp(join(root, entry), join(dist, entry), { recursive: true });
}

if (selfTest) {
  const constantsPath = join(dist, "src/constants.js");
  const constants = await readFile(constantsPath, "utf8");
  await writeFile(constantsPath, constants.replace('DB_NAME = "portable-pdf-reader"', 'DB_NAME = "portable-pdf-reader-selftest"'));
  const suite = await readFile(join(root, "tests/browser-selftests.js"), "utf8");
  await appendFile(join(dist, "app.js"), "\n" + suite);
  const indexPath = join(dist, "index.html");
  const html = await readFile(indexPath, "utf8");
  await writeFile(indexPath, html.replace("import { startReader }", "import { startBrowserSelfTests as startReader }"));
}

await writeFile(join(dist, ".nojekyll"), "");

console.log(`Static site built at ${dist}`);
