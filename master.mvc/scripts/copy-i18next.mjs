import { copyFile, mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("../", import.meta.url));
const target = join(root, "wwwroot", "lib", "i18next");
await mkdir(target, { recursive: true });
const files = [
  ["node_modules/i18next/dist/umd/i18next.min.js", "i18next.min.js"],
  ["node_modules/i18next-http-backend/i18nextHttpBackend.min.js", "i18next-http-backend.min.js"],
  ["node_modules/i18next-browser-languagedetector/dist/umd/i18nextBrowserLanguageDetector.min.js", "i18next-browser-language-detector.min.js"]
];
for (const [source, name] of files) {
  const from = join(root, source);
  const to = join(target, name);
  await mkdir(dirname(to), { recursive: true });
  await copyFile(from, to);
}
const packages = ["i18next", "i18next-http-backend", "i18next-browser-languagedetector"];
const notices = [];
for (const name of packages) {
  const packagePath = join(root, "node_modules", name, "package.json");
  const metadata = JSON.parse(await readFile(packagePath, "utf8"));
  const licenseName = metadata.license || "MIT";
  const licensePath = join(root, "node_modules", name, "LICENSE");
  let license = "";
  try { license = await readFile(licensePath, "utf8"); } catch {}
  notices.push(`${name} ${metadata.version} (${licenseName})\n${license}`);
}
await writeFile(join(target, "THIRD-PARTY-NOTICES.txt"), notices.join("\n\n"), "utf8");
const fontSource = join(root, "node_modules", "@fontsource", "ibm-plex-sans-arabic", "files");
const fontTarget = join(root, "wwwroot", "fonts");
await mkdir(fontTarget, { recursive: true });
for (const weight of ["400", "500", "600", "700"]) {
  const file = `ibm-plex-sans-arabic-arabic-${weight}-normal.woff2`;
  await copyFile(join(fontSource, file), join(fontTarget, file));
}
const fontLicense = await readFile(join(root, "node_modules", "@fontsource", "ibm-plex-sans-arabic", "LICENSE"), "utf8");
await writeFile(join(fontTarget, "IBM-Plex-Sans-Arabic-OFL.txt"), fontLicense, "utf8");
console.log(`Copied ${files.length} i18next browser assets.`);
