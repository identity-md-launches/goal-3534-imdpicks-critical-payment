// Translation coverage check. Run from web/: `node scripts/i18n-check.mjs` (add --list to print missing keys as JSON).
// 1. Collects every English string the interface translates: string literals passed to t()/tr() (including both
//    branches of a ternary and ??), plus the label tables and helpers whose values are passed to t() indirectly.
// 2. Bundles src/i18n.ts with esbuild and asks hasEntry(lang, key) for every non-English language
//    (en-NG uses the English source text by design).
// 3. Checks every entry keeps its {placeholders}.
// Exits 1 when any key has no entry in any language, or a placeholder is lost.
import ts from "typescript";
import { build } from "esbuild";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";

const SRC = path.resolve(path.dirname(new URL(import.meta.url).pathname), "../src");
// Declarations whose string values reach t() through a variable (t(LABEL[s]), t(n.label), t(verifyNote(f)) …).
const INDIRECT = new Set(["NAV", "DAYS", "LABEL", "LABELS", "FAILED", "paymentRows", "CHECKS", "DISCARD", "STATUS", "RESULT", "SPORTS", "verifyNote", "lineLabels", "errText"]);
// Object properties whose string values are passed to t() (tutorial steps, backtest reasons, labels, swarm `why`).
const PROPS = new Set(["label", "k", "body", "reason", "why", "l", "market"]);
const keys = new Map();
const add = (m, f, src) => { if (!keys.has(m.text) && /[A-Za-z]/.test(m.text) && !m.text.startsWith("#/")) keys.set(m.text, `${f}:${src.getLineAndCharacterOfPosition(m.getStart()).line + 1}`); };
const isStr = (m) => ts.isStringLiteral(m) || ts.isNoSubstitutionTemplateLiteral(m);
for (const f of fs.readdirSync(SRC)) {
  if (!/\.tsx?$/.test(f) || f.startsWith("i18n")) continue;
  const src = ts.createSourceFile(f, fs.readFileSync(path.join(SRC, f), "utf8"), ts.ScriptTarget.Latest, true);
  const lit = (m) => {
    if (isStr(m)) add(m, f, src);
    else if (ts.isConditionalExpression(m)) { lit(m.whenTrue); lit(m.whenFalse); }
    else if (ts.isParenthesizedExpression(m)) lit(m.expression);
    else if (ts.isBinaryExpression(m) && m.operatorToken.kind === ts.SyntaxKind.QuestionQuestionToken) { lit(m.left); lit(m.right); }
  };
  const skip = (n) => (ts.isPropertyAssignment(n.parent) && (n.parent.name === n || ["id", "hash"].includes(n.parent.name.getText()))) || ts.isLiteralTypeNode(n.parent);
  const all = (n) => { if (isStr(n) && !skip(n) && !ts.isElementAccessExpression(n.parent) && !(ts.isBinaryExpression(n.parent) && /=/.test(ts.tokenToString(n.parent.operatorToken.kind) ?? "") && n.parent.operatorToken.kind !== ts.SyntaxKind.EqualsToken)) add(n, f, src); ts.forEachChild(n, all); };
  const visit = (n) => {
    if (ts.isCallExpression(n) && ts.isIdentifier(n.expression) && (n.expression.text === "t" || n.expression.text === "tr") && n.arguments[0]) lit(n.arguments[0]);
    if ((ts.isVariableDeclaration(n) || ts.isFunctionDeclaration(n)) && n.name && ts.isIdentifier(n.name) && INDIRECT.has(n.name.text)) all(n);
    if (ts.isPropertyAssignment(n) && ts.isIdentifier(n.name) && PROPS.has(n.name.text)) lit(n.initializer);
    if (ts.isPropertyAssignment(n) && ts.isIdentifier(n.name) && n.name.text === "act" && ts.isArrayLiteralExpression(n.initializer) && n.initializer.elements[0]) lit(n.initializer.elements[0]);
    if (ts.isVariableDeclaration(n) && n.name && ts.isIdentifier(n.name) && n.name.text === "why" && n.initializer) lit(n.initializer);
    ts.forEachChild(n, visit);
  };
  visit(src);
}

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "i18n-check-"));
const out = path.join(tmp, "i18n.mjs");
await build({
  stdin: { resolveDir: SRC, loader: "ts", contents: `export * from "./i18n"; export { UI_ROWS, UI_KEYS } from "./i18n-ui"; export { ROWS, KEYS } from "./i18n-langs"; export { PAY_ROWS, PAY_KEYS } from "./i18n-pay";` },
  bundle: true, format: "esm", platform: "node", outfile: out, logLevel: "error" });
globalThis.localStorage ??= { getItem: () => null, setItem: () => {} };
globalThis.document ??= { documentElement: {} };
const { hasEntry, tr, setLang, LANGS, UI_ROWS, UI_KEYS, ROWS, KEYS, PAY_ROWS, PAY_KEYS } = await import(pathToFileURL(out).href);
const ph = (s) => [...s.matchAll(/\{\w+\}/g)].map((x) => x[0]).sort().join(",");
const missing = {};
const broken = [];
let fails = 0;
// Aligned catalogues: every row has exactly one entry per key.
for (const [name, rows, ks] of [["i18n-langs", ROWS, KEYS], ["i18n-pay", PAY_ROWS, PAY_KEYS], ["i18n-ui", UI_ROWS, UI_KEYS]])
  for (const [l, row] of Object.entries(rows)) if (row.length !== ks.length) { broken.push(`${name} ${l}: ${row.length} entries for ${ks.length} keys`); fails++; }
// i18n-ui rows carry "// N" markers; the Nth element must follow marker N, so a dropped line cannot shift the rest unnoticed.
for (const f of fs.readdirSync(path.join(SRC, "i18n-ui"))) {
  if (["index.ts", "fr.ts"].includes(f)) continue;
  let n = 0;
  for (const line of fs.readFileSync(path.join(SRC, "i18n-ui", f), "utf8").split("\n")) {
    const m = /^\s*\/\/ (\d+)$/.exec(line);
    if (m && Number(m[1]) !== n) { broken.push(`i18n-ui/${f}: marker ${m[1]} sits at element ${n}`); fails++; }
    if (/^\s*"/.test(line)) n++;
  }
}
for (const { id } of LANGS) {
  if (id === "en" || id === "en-NG") continue;
  setLang(id);
  for (const [k, at] of keys) {
    if (!hasEntry(id, k)) { (missing[id] ??= []).push([k, at]); fails++; continue; }
    if (ph(tr(k)) !== ph(k)) { broken.push(`${id} ${at} ${JSON.stringify(k)} -> ${JSON.stringify(tr(k))}`); fails++; }
  }
}
fs.rmSync(tmp, { recursive: true, force: true });
if (process.argv.includes("--list")) { console.log(JSON.stringify(missing, null, 1)); process.exit(0); }
console.log(`${keys.size} translatable source strings checked in ${LANGS.length - 2} non-English languages.`);
for (const [id, list] of Object.entries(missing)) {
  console.log(`FAIL ${id}: ${list.length} missing`);
  for (const [k, at] of list.slice(0, 5)) console.log(`  ${at} ${JSON.stringify(k)}`);
}
for (const b of broken) console.log(`FAIL ${b}`);
if (!fails) console.log("PASS every string has an entry in every language, with its placeholders kept.");
process.exit(fails ? 1 : 0);
