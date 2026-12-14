// Render the downloadable guide and API contract from their authored sources.
// `--check` reports stale exports without writing anything.
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const repository = resolve(root, "..");
const check = process.argv.includes("--check");
// Compare and write LF so Windows checkouts (autocrlf) are not reported as stale.
const read = path => readFileSync(path, "utf8").replace(/\r\n/g, "\n");
const label = path => relative(repository, path).replaceAll("\\", "/");

const CONTRACT_LINK = "/docs/resolve.openapi.json";
const { edition, articles } = JSON.parse(read(resolve(root, "content/docs.json")));
const anchor = title => title.toLowerCase().replace(/[^\p{L}\p{N}\s-]/gu, "").trim().replace(/\s+/g, "-");

function assertUnique(values, kind) {
  const duplicate = values.find((value, index) => values.indexOf(value) !== index);
  if (duplicate !== undefined) throw new Error(`Duplicate ${kind}: ${duplicate}`);
}
assertUnique(articles.map(article => article.slug), "guide slug");
for (const article of articles) assertUnique(article.sections.map(section => section.id), `section id in ${article.slug}`);

function link(href, contractHref) {
  if (href === CONTRACT_LINK) return contractHref;
  if (!href.startsWith("/docs/")) return href;
  const [slug, section] = href.slice("/docs/".length).split("#");
  const article = articles.find(entry => entry.slug === slug);
  const target = section ? article?.sections.find(entry => entry.id === section) : article;
  if (!target) throw new Error(`Broken guide link: ${href}`);
  return "#" + anchor(target.title);
}

function renderBlock(block, contractHref) {
  switch (block.type) {
    case "paragraph": return block.text;
    case "note": return `> **${block.title}**\n> ${block.text.replaceAll("\n", "\n> ")}`;
    case "list": return block.items.map(item => `- ${item}`).join("\n");
    case "steps": return block.items.map((item, index) => `${index + 1}. ${item}`).join("\n");
    case "code": return "```" + block.language + "\n" + block.text + "\n```";
    case "table": {
      const row = cells => `| ${cells.map(cell => cell.replaceAll("|", "\\|")).join(" | ")} |`;
      return [row(block.columns), row(block.columns.map(() => "---")), ...block.rows.map(row)].join("\n");
    }
    case "links": return block.items.map(item => `- [${item.label}](${link(item.href, contractHref)})`).join("\n");
    default: throw new Error(`Unknown documentation block: ${block.type}`);
  }
}

function renderGuide(contractHref) {
  return [
    "# Resolve guide", edition,
    "A practical guide for merchants, buyers and developers. All examples use placeholders or synthetic order data.",
    "## Contents",
    ...articles.map(article => `- [${article.title}](#${anchor(article.title)})`),
    ...articles.flatMap(article => [
      `## ${article.title}`, article.description,
      ...article.sections.flatMap(section => [`### ${section.title}`, ...section.blocks.map(block => renderBlock(block, contractHref))]),
    ]),
  ].join("\n\n") + "\n";
}

const exports = [[resolve(root, "public/docs/resolve-guide.md"), renderGuide("resolve.openapi.json")]];

// Hosts may upload only the frontend directory. Repository-level files are then
// absent, so keep the committed contract download instead of failing the build.
if (existsSync(resolve(repository, "docs"))) {
  exports.push([resolve(repository, "docs/RESOLVE_GUIDE.md"), renderGuide("../postman/contracts/resolve.openapi.json")]);
}
const canonicalContract = resolve(repository, "postman/contracts/resolve.openapi.json");
const publicContract = resolve(root, "public/docs/resolve.openapi.json");
const hasCanonical = existsSync(canonicalContract);
const contract = read(hasCanonical ? canonicalContract : publicContract);
if (!JSON.parse(contract).paths) throw new Error("The OpenAPI contract has no paths.");
if (hasCanonical) exports.push([publicContract, contract]);
else console.log("Canonical OpenAPI contract not available; keeping the committed download.");

const stale = exports.filter(([path, text]) => !existsSync(path) || read(path) !== text);
if (check) {
  for (const [path] of stale) console.error(`Stale export: ${label(path)}`);
  if (stale.length) {
    console.error("Run npm run docs:export.");
    process.exitCode = 1;
  } else console.log("Documentation exports are current.");
} else {
  for (const [path, text] of stale) {
    writeFileSync(path, text);
    console.log(`Updated ${label(path)}`);
  }
  if (!stale.length) console.log("Documentation exports are current.");
}
