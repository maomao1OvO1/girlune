// Build the self-contained Girlune.html from index.html + icon.svg.
// Usage: node scripts/build-html.mjs
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { createHash } from "node:crypto";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const source = readFileSync(join(root, "index.html"), "utf8");
const svg = readFileSync(join(root, "icon.svg"));
const dataUri = "data:image/svg+xml;base64," + svg.toString("base64");

const targets = [
  ['href="icon.svg"', `href="${dataUri}"`],
  ['src="icon.svg"', `src="${dataUri}"`]
];

let packaged = source;
for (const [from, to] of targets) {
  const count = packaged.split(from).length - 1;
  if (count !== 1) throw new Error(`Expected exactly one ${from} in index.html, found ${count}`);
  packaged = packaged.replace(from, to);
}

if (/(?:href|src)=["']icon\.svg["']/.test(packaged)) {
  throw new Error("Packaged HTML still references external icon.svg");
}
if (!packaged.includes('href="data:image/svg+xml;base64,') || !packaged.includes('src="data:image/svg+xml;base64,')) {
  throw new Error("Packaged HTML is missing an embedded icon");
}

const outputs = [join(root, "Girlune.html"), join(root, "android", "assets", "girlune.html")];
for (const out of outputs) {
  mkdirSync(dirname(out), { recursive: true });
  writeFileSync(out, packaged, "utf8");
}

const hash = createHash("sha256").update(packaged).digest("hex");
console.log(`Built ${outputs.length} self-contained HTML files (${Buffer.byteLength(packaged, "utf8")} bytes, sha256 ${hash}).`);
for (const out of outputs) console.log(" - " + out);
