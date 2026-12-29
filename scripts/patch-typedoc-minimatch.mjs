import { readFileSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";

const require = createRequire(import.meta.url);
const packagePath = require.resolve("typedoc/package.json");
const typedocRoot = dirname(packagePath);
const typedocPackage = JSON.parse(readFileSync(packagePath, "utf8"));

if (typedocPackage.version !== "0.28.20") {
  throw new Error(
    `The minimatch compatibility patch expects TypeDoc 0.28.20, received ${typedocPackage.version}.`,
  );
}

const sourcePath = join(typedocRoot, "dist", "node-utils.js");
const source = readFileSync(sourcePath, "utf8");
const replacement = 'return mini.match(childPath.join("/"), /* partial */ true);';

// TypeDoc 0.28.20 passes tokenized paths to Minimatch#matchOne, removed in v11.
// Keep the same partial-directory check through Minimatch's public string API.
if (source.includes(replacement)) {
  process.exit(0);
}

const legacyCall = /return mini\.set\.some\(\(row\) => mini\.matchOne\(\s*childPath,\s*row,\s*\/\* partial \*\/\s*true\s*\)\);/g;
const matches = source.match(legacyCall);
if (matches?.length !== 1) {
  throw new Error(
    `Expected one TypeDoc 0.28.20 partial matchOne call, found ${matches?.length ?? 0}.`,
  );
}

writeFileSync(sourcePath, source.replace(legacyCall, replacement));
