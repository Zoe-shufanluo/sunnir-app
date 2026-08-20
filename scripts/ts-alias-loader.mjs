// Custom Node resolve hook for validation scripts.
//
// It teaches Node's TypeScript loader (Node 24 --experimental-strip-types)
// two things that Node does not do natively:
//
//   1. Resolve the "@/*" path alias from tsconfig.json to the project root.
//   2. Resolve extensionless relative/alias imports to their .ts or .tsx file.
//
// This is used only by scripts/validate_phase3_integration.mjs to exercise the
// real TypeScript modules in an integration test. It is NOT used by Next.js
// (Next has its own bundler resolution) and does not affect production builds.

import { statSync } from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

let projectRoot;

export async function initialize(data) {
  projectRoot = data?.projectRoot;
  if (!projectRoot) {
    throw new Error("ts-alias-loader: projectRoot missing from initialize data");
  }
}

function isFile(p) {
  try {
    return statSync(p).isFile();
  } catch {
    return false;
  }
}

function firstExisting(candidates) {
  for (const p of candidates) {
    if (isFile(p)) return p;
  }
  return null;
}

const KNOWN_MODULE_EXTS = new Set([".ts", ".tsx", ".mts", ".mjs", ".cjs", ".js", ".json"]);

function candidatesFor(basePath) {
  const ext = path.extname(basePath);
  // Only treat as pre-extensioned if the extension is one we would resolve.
  // e.g. "aucklandPlaces.v0_4" has path.extname === ".v0_4" but is NOT a module extension.
  if (ext && KNOWN_MODULE_EXTS.has(ext)) return [basePath];
  return [
    `${basePath}.ts`,
    `${basePath}.tsx`,
    `${basePath}.mts`,
    `${basePath}.mjs`,
    `${basePath}.js`,
    path.join(basePath, "index.ts"),
    path.join(basePath, "index.tsx"),
    path.join(basePath, "index.mts"),
    path.join(basePath, "index.mjs"),
    path.join(basePath, "index.js"),
  ];
}

// Bare specifiers that Next expects to be resolved via its bundler, but which
// Node ESM cannot resolve without an explicit ".js" suffix. Route files under
// app/api/**/route.ts import `next/server` at the top of the file, so validation
// scripts that load a route module through this loader need this shim.
const NEXT_BARE_REDIRECTS = new Map([
  ["next/server", "next/server.js"],
  ["next/headers", "next/headers.js"],
]);

export async function resolve(specifier, context, nextResolve) {
  const redirect = NEXT_BARE_REDIRECTS.get(specifier);
  if (redirect) {
    return nextResolve(redirect, context);
  }

  // "@/foo/bar" -> "<projectRoot>/foo/bar(.ts|.tsx|/index.ts|...)"
  if (specifier.startsWith("@/")) {
    const rel = specifier.slice(2);
    const base = path.join(projectRoot, rel);
    const hit = firstExisting(candidatesFor(base));
    if (hit) {
      return nextResolve(pathToFileURL(hit).href, context);
    }
  }

  // Relative import from a .ts source without an extension. Node's built-in
  // TypeScript loader requires explicit extensions on relative imports.
  if (
    (specifier.startsWith("./") || specifier.startsWith("../")) &&
    context.parentURL &&
    !path.extname(specifier)
  ) {
    const parentDir = path.dirname(fileURLToPath(context.parentURL));
    const base = path.resolve(parentDir, specifier);
    const hit = firstExisting(candidatesFor(base));
    if (hit) {
      return nextResolve(pathToFileURL(hit).href, context);
    }
  }

  return nextResolve(specifier, context);
}
