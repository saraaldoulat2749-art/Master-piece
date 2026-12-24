import { readdir, readFile, writeFile } from "node:fs/promises";
import { join, relative } from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("../", import.meta.url));
async function walk(folder, pattern) {
  const result = [];
  for (const entry of await readdir(folder, { withFileTypes: true })) {
    if (["bin", "obj", "node_modules", ".git", ".vs"].includes(entry.name)) continue;
    const path = join(folder, entry.name);
    if (entry.isDirectory()) result.push(...await walk(path, pattern));
    else if (pattern.test(entry.name)) result.push(path);
  }
  return result;
}
const viewFiles = await walk(join(root, "Views"), /\.cshtml$/i);
const scriptFiles = await walk(join(root, "wwwroot", "js"), /\.js$/i);
const dynamicText = /(?:textContent|innerHTML|insertAdjacentHTML|\.html\(|alert\(|confirm\(|prompt\(|placeholder\s*=|setCustomValidity|aria-label\s*=)/;
// This list is intentionally manual. Add a file only after reading its complete
// contents and verifying localized behavior and direction handling.
const manuallyDone = new Set([
  "Views/Nav/index.cshtml",
  "Views/Footer/index.cshtml",
  "Views/shared/notifications.cshtml",
  "Views/Auth/login.cshtml",
  "Views/Auth/register.cshtml",
  "Views/Auth/forgot-password.cshtml",
  "Views/Auth/change-password.cshtml",
  "Views/Appointments/index.cshtml",
  "Views/Appointments/Time/index.cshtml",
  "Views/Appointments/Review/index.cshtml",
  "Views/Appointments/Payment/index.cshtml",
  "Views/Appointments/Success/index.cshtml",
  "Views/Store/index.cshtml",
  "Views/Store/Basket/checkout.cshtml",
  "Views/Store/Basket/confirmation.cshtml",
  "Views/Home/Index.cshtml",
  "Views/Home/Master.cshtml",
  "Views/services/index.cshtml",
  "Views/services/details/ai.cshtml",
  "Views/services/details/appointments.cshtml",
  "Views/services/details/elderly.cshtml",
  "Views/services/details/medicine.cshtml",
  "Views/services/details/store.cshtml",
  "wwwroot/js/controllers/Footer/footer.js",
  "wwwroot/js/controllers/shared/notifications.js",
  "wwwroot/js/controllers/Home/faq.js",
  "wwwroot/js/controllers/Home/Master.js",
  "wwwroot/js/controllers/services/script.js",
  "wwwroot/js/controllers/services/details/detail.js",
  "wwwroot/js/controllers/auth.js",
  "wwwroot/js/controllers/log in/login.js",
  "wwwroot/js/controllers/log in/register.js",
  "wwwroot/js/controllers/log in/forgot-password.js",
  "wwwroot/js/controllers/log in/auth-motion.js",
  "wwwroot/js/controllers/Book/script.js",
  "wwwroot/js/controllers/Book/Time/script.js",
  "wwwroot/js/controllers/Book/Review/script.js",
  "wwwroot/js/controllers/Book/Payment/script.js",
  "wwwroot/js/controllers/Book/Success/script.js"
  ,"wwwroot/js/controllers/Store/script.js"
  ,"wwwroot/js/controllers/Store/Basket/checkout.js"
]);
const scannerMisses = new Map([
  ["wwwroot/js/controllers/Footer/footer.js", "Done"],
  ["wwwroot/js/controllers/Home/faq.js", "Done"],
  ["wwwroot/js/controllers/Home/Master.js", "Done"],
  ["wwwroot/js/controllers/services/script.js", "Done"],
  ["wwwroot/js/models/page-state.js", "Partial · backend error copy awaits batch 9"],
  ["wwwroot/js/models/careplus-clinic.js", "Partial · API errors and shared backend text await batch 9"],
  ["wwwroot/js/models/careplus-data.js", "Partial · API error copy awaits batch 9"],
  ["wwwroot/js/models/careplus-pharmacy.js", "Partial · pharmacy errors await batch 5 / 9"],
  ["wwwroot/js/models/nurse-availability.js", "Partial · schedule message awaits batch 7"],
  ["wwwroot/js/models/professional-licenses.js", "Partial · verification errors await batch 7 / 9"]
]);
const rows = [];
for (const path of [...viewFiles, ...scriptFiles]) {
  const source = await readFile(path, "utf8");
  const isScript = path.endsWith(".js");
  const usesI18n = /data-i18n|NabdaI18n|\.t\s*\(/.test(source);
  const hasDynamicText = isScript && dynamicText.test(source);
  const relativePath = relative(root, path).replaceAll("\\", "/");
  const translationStatus = manuallyDone.has(relativePath) ? "Done" : usesI18n ? "Partial" : "Not started";
  const viewKind = /(^|\/)Views\/Shared\/_ViewImports\.cshtml$/i.test(relativePath)
    ? "View metadata"
    : /(^|\/)Views\/Shared\/_/i.test(relativePath) || /\/shared\//i.test(relativePath)
      ? "Partial/layout/shared view"
      : "Razor page";
  rows.push({ path: relativePath, kind: isScript ? "JavaScript" : viewKind, translationStatus, rtlStatus: manuallyDone.has(relativePath) ? "Done" : isScript ? "Partial" : usesI18n ? "Partial" : "Not started", dynamic: hasDynamicText });
}
const area = p => p.path.startsWith("Views/") ? (p.path.split("/")[1] || "Root") : p.path.split("/").slice(0, 3).join("/");
const lines = [
  "# Page and script localization coverage checklist",
  "",
  "Generated inventory of all Razor views and browser JavaScript under `wwwroot/js`. `Done` is limited to manually reviewed files, not inferred by the scanner. `Partial` means some i18n markers/helper usage exists. Visual verification is tracked separately.",
  "",
  `Generated ${new Date().toISOString().slice(0, 10)}. Razor views: ${viewFiles.length}. Browser JavaScript files: ${scriptFiles.length}.`,
  "",
  "## Razor views, partials, layouts, and areas",
  "",
  "| Area | File | Translation | RTL |",
  "|---|---|---:|---:|",
  ...rows.filter(x => x.kind !== "JavaScript").map(x => `| ${area(x)} · ${x.kind} | \`${x.path}\` | ${x.translationStatus} | ${x.rtlStatus} |`),
  "",
  "## JavaScript with user-facing text or translation hooks",
  "",
  "| File | Translation | RTL / mirrored UI |",
  "|---|---:|---:|",
  ...rows.filter(x => x.kind === "JavaScript" && x.dynamic).map(x => `| \`${x.path}\` | ${x.translationStatus} | ${x.rtlStatus} |`),
  "",
  `JavaScript files without the common dynamic-text patterns above: ${rows.filter(x => x.kind === "JavaScript" && !x.dynamic).length}. They still require review for user-facing strings assembled through other APIs.`,
  "",
  "## Coverage by feature",
  "",
  "| Feature / area | Files | Current state |",
  "|---|---:|---|",
  ...[...new Set(rows.map(area))].sort().map(name => {
    const group = rows.filter(x => area(x) === name);
    const state = group.every(x => x.translationStatus === "Partial") ? "Partial" : group.some(x => x.translationStatus === "Partial") ? "Partial" : "Not started";
    return `| ${name} | ${group.length} | ${state} |`;
  }),
  "",
  "## Additional user-facing surfaces",
  "",
  "| Surface | Translation | RTL / locale |",
  "|---|---:|---:|",
  "| Email templates and account lifecycle messages in `Services/AccountService.cs` | Partial | Not applicable |",
  "| API error prose and validation strings in `Resources/Localization/SharedResource*.resx` | Partial | Not applicable |",
  "| Notifications rendered by `wwwroot/js/controllers/shared/notifications.js` | Partial | Partial |",
  "| Browser titles and meta descriptions | Partial | Not applicable |",
  "| Database-backed names such as providers, products, and service areas | Not started | Not applicable |",
  "| Runtime navbar fragment in `wwwroot/Nav/index.html` | Done | Done · shared responsive rules |",
  "",
  "## Nine JavaScript files missed by the original scan",
  "",
  "| File | Manual review result |",
  "|---|---|",
  ...[...scannerMisses].map(([path, state]) => `| \`${path}\` | ${state} |`),
  "",
  "## Completion notes",
  "",
  "- No page is marked Done solely because a language toggle exists.",
  "- API values, enum/status codes, property names, and request data must remain stable while only human-readable text is localized.",
  "- Email templates, notifications, validation messages, API error prose, titles/meta, alt text, dynamic JS strings, RTL table/form/dialog layouts, and live checks at 375px, 768px, and 1440px are separate coverage obligations.",
  "- No database migration is included. Any localized database-content schema remains a proposal pending approval."
];
await writeFile(join(root, "docs", "i18n-coverage-checklist.md"), lines.join("\n") + "\n", "utf8");
console.log(`Wrote checklist for ${viewFiles.length} Razor views and ${scriptFiles.length} JavaScript files.`);
