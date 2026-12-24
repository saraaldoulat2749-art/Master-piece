import { readdir, readFile } from "node:fs/promises";
import { join, relative } from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("../wwwroot/i18n/", import.meta.url));
async function listJson(directory) {
  const found = [];
  for (const entry of await readdir(directory, { withFileTypes: true })) {
    const path = join(directory, entry.name);
    if (entry.isDirectory()) found.push(...await listJson(path));
    else if (entry.isFile() && entry.name.endsWith(".json")) found.push(path);
  }
  return found;
}
function keys(value, prefix = "") {
  return Object.entries(value).flatMap(([key, child]) => {
    const name = prefix ? `${prefix}.${key}` : key;
    return child && typeof child === "object" && !Array.isArray(child) ? keys(child, name) : [name];
  }).sort();
}
const [en, ar] = await Promise.all(["en", "ar"].map(language => listJson(join(root, language))));
const rel = files => files.map(path => relative(join(root, files === en ? "en" : "ar"), path).replaceAll("\\", "/")).sort();
const enFiles = rel(en), arFiles = rel(ar);
const errors = [];
if (JSON.stringify(enFiles) !== JSON.stringify(arFiles)) errors.push(`Locale file mismatch. en=${enFiles.join(", ")} ar=${arFiles.join(", ")}`);
for (const file of enFiles.filter(file => arFiles.includes(file))) {
  const [english, arabic] = await Promise.all(["en", "ar"].map(async language => JSON.parse(await readFile(join(root, language, file), "utf8"))));
  const a = keys(english), b = keys(arabic);
  if (JSON.stringify(a) !== JSON.stringify(b)) errors.push(`${file} key mismatch. Missing in ar: ${a.filter(key => !b.includes(key)).join(", ") || "none"}. Missing in en: ${b.filter(key => !a.includes(key)).join(", ") || "none"}.`);
}
const englishKeys = new Set();
for (const file of enFiles) {
  const bundle = JSON.parse(await readFile(join(root, "en", file), "utf8"));
  for (const key of keys(bundle)) englishKeys.add(key);
}
const projectRoot = fileURLToPath(new URL("../", import.meta.url));
async function listMarkup(directory) {
  const found = [];
  for (const entry of await readdir(directory, { withFileTypes: true })) {
    const path = join(directory, entry.name);
    if (entry.isDirectory()) found.push(...await listMarkup(path));
    else if (entry.isFile() && /\.(?:cshtml|html)$/.test(entry.name)) found.push(path);
  }
  return found;
}
const markup = await listMarkup(join(projectRoot, "Views"));
markup.push(...await listMarkup(join(projectRoot, "wwwroot")));
for (const path of markup) {
  const source = await readFile(path, "utf8");
  for (const match of source.matchAll(/\bdata-i18n(?:-(?:placeholder|title|aria-label|alt|prompt|content))?\s*=\s*"([^"]+)"/g)) {
    if (match[1] === "@entry.Translation") continue;
    if (!englishKeys.has(match[1])) errors.push(`${relative(projectRoot, path)} references missing translation key ${match[1]}.`);
  }
  if (path.replaceAll("\\", "/").toLowerCase().endsWith("/views/shared/_adminsidebar.cshtml")) {
    for (const match of source.matchAll(/\bTranslation\s*=\s*"([^"]+)"/g)) {
      if (!englishKeys.has(match[1])) errors.push(`${relative(projectRoot, path)} references missing translation key ${match[1]}.`);
    }
  }
}
if (errors.length) { console.error(errors.join("\n")); process.exitCode = 1; }
else console.log(`en/ar key parity passed across ${enFiles.length} feature namespaces.`);
