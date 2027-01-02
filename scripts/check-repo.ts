// What only this extension needs. `turbowarp-extension-tools repo check` runs first and checks
// what the whole family shares.
import { readdir, readFile } from "node:fs/promises";
import { dirname, join, relative, resolve } from "node:path";
import process from "node:process";
import { fileURLToPath } from "node:url";

const projectRoot = resolve(dirname(fileURLToPath(import.meta.url)), "..");

async function readText(path: string): Promise<string> {
  return readFile(resolve(projectRoot, path), "utf8");
}

async function readJson<T>(path: string): Promise<T> {
  return JSON.parse(await readText(path)) as T;
}

function requireText(source: string, expected: string, label: string) {
  if (!source.includes(expected)) {
    throw new Error(`${label} does not contain ${expected}.`);
  }
}

function forbidText(source: string, forbidden: string, label: string) {
  if (source.includes(forbidden)) {
    throw new Error(`${label} must not contain ${forbidden}.`);
  }
}

async function collectTextFiles(directory: string, files: string[] = []): Promise<string[]> {
  for (const entry of await readdir(directory, { withFileTypes: true })) {
    if (entry.name === "node_modules" || entry.name === ".git") continue;
    const path = join(directory, entry.name);
    if (entry.isDirectory()) {
      await collectTextFiles(path, files);
      continue;
    }
    if (
      /\.(?:css|d\.ts|html|json|js|md|mjs|ts|tsx|txt|yaml|yml)$/u.test(
        entry.name,
      )
    ) {
      files.push(path);
    }
  }
  return files;
}

const [manifest, policy, extensionManifest, readme, japaneseReadme, englishPage, japanesePage, license] =
  await Promise.all([
    readJson<{ name: string; version: string }>("package.json"),
    readJson<{ extensionId: string }>("repo-policy.json"),
    readJson<{ id: string }>("dist/extension-manifest.json"),
    readText("README.md"),
    readText("README.ja.md"),
    readText("docs/index.html"),
    readText("docs/ja/index.html"),
    readText("LICENSE"),
  ]);

if (manifest.name !== "@kubohiroya/turbowarp-camera-source") {
  throw new Error("package.json has an unexpected name.");
}
if (extensionManifest.id !== policy.extensionId) {
  throw new Error("dist/extension-manifest.json has an unexpected extension ID.");
}

// The human-facing product name. The repository slug, the npm package and the extension ID keep
// their hyphens and are code; this is the name a reader sees, and it is three words (#1).
requireText(englishPage, "TurboWarp Camera Source", "docs/index.html");
requireText(japanesePage, "TurboWarp Camera Source", "docs/ja/index.html");
for (const [text, file] of [
  [readme, "README.md"],
  [japaneseReadme, "README.ja.md"],
  [englishPage, "docs/index.html"],
  [japanesePage, "docs/ja/index.html"],
] as const) {
  if (text.includes("TurboWarp-Camera-Source")) {
    throw new Error(`${file} writes the product name as TurboWarp-Camera-Source.`);
  }
}
// The family's switcher, which the TurboWarp Plus package list reads
// (kubohiroya/turbowarp-extension-template#41).
requireText(readme, "English | [日本語](README.ja.md)", "README.md");
requireText(japaneseReadme, "[English](README.md) | 日本語", "README.ja.md");

requireText(license, "9. Miscellaneous", "LICENSE");

const cdnUrl = `https://cdn.jsdelivr.net/npm/${manifest.name}@${manifest.version}/dist/camera-source.js`;
for (const [text, file] of [[readme, "README.md"], [japaneseReadme, "README.ja.md"]] as const) {
  requireText(text, "SPDX-License-Identifier: MPL-2.0", file);
  requireText(text, cdnUrl, file);
}

const bundle = await readText("dist/camera-source.js");

// The host reads the leading comments before allowing extension code to run.
const header = bundle.match(/^(?:\/\/[^\n]*(?:\n|$))*/u)?.[0] ?? "";
if (!/^\/\/ Unsandboxed: required$/mu.test(header)) {
  throw new Error("dist/camera-source.js must declare Unsandboxed: required in its header.");
}

for (const expected of [
  "Name: Camera Source",
  "ID: kubohiroyacamerasource",
  "License: MPL-2.0",
  "startSharedCamera",
  "stopSharedCamera",
  "acquireCamera",
  "adoptCamera",
  "https://kubohiroya.github.io/turbowarp-camera-source/",
]) {
  requireText(bundle, expected, "dist/camera-source.js");
}

for (const file of await collectTextFiles(projectRoot)) {
  const relativePath = relative(projectRoot, file);
  if (relativePath === "scripts/check-repo.ts") continue;
  const source = await readFile(file, "utf8");
  forbidText(source, ["tm", "pose"].join(""), relativePath);
  forbidText(source, ["TM", "Pose"].join(""), relativePath);
  forbidText(source, ["TM", "POSE"].join(""), relativePath);
  forbidText(source, ["turbowarp", "tm", "pose"].join("-"), relativePath);
  forbidText(source, ["README", "ja.md"].join("_"), relativePath);
}

process.stdout.write("Repository policy is aligned.\n");
