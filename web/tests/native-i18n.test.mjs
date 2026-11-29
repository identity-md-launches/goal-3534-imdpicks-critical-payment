// Offline catalogue coverage for the actual checkout and every nested native source file.
import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync, readdirSync } from "node:fs";
import { join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";
import ts from "typescript";

const web = fileURLToPath(new URL("..", import.meta.url));
const languages = ["fr", "es", "ru", "ja", "zh", "pt", "it", "th", "pcm"];
const placeholders = (text) => [...text.matchAll(/\{\w+\}/g)].map(([value]) => value).sort();
function sourceFiles(dir) {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name);
    return entry.isDirectory() ? sourceFiles(path) : /\.tsx?$/.test(entry.name) ? [path] : [];
  }).sort();
}
const paths = [join(web, "src/checkout.tsx"), ...sourceFiles(join(web, "src/native"))];
const program = ts.createProgram(paths, {
  target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ESNext,
  moduleResolution: ts.ModuleResolutionKind.Bundler, jsx: ts.JsxEmit.ReactJSX,
  strict: true, noEmit: true, skipLibCheck: true,
});
const checker = program.getTypeChecker();
function walk(node, visit) {
  visit(node);
  ts.forEachChild(node, (child) => walk(child, visit));
}
const stringLiteral = (node) => ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node);
const placeholder = (node) => `{${node.getText().replace(/\W+/g, "_")}}`;

function collectMessages(source) {
  const keys = new Map();
  const calls = [];
  walk(source, (node) => { if (ts.isCallExpression(node)) calls.push(node); });
  // Resolve constants (including imported limits), narrowed unions and finite helper arguments.
  // This also expands requiredLine(field) to each actual error the checkout can display.
  function finite(node) {
    if (stringLiteral(node)) return [node.text];
    const type = checker.getTypeAtLocation(node);
    const types = type.isUnion() ? type.types : [type];
    const values = types.filter((value) => value.isStringLiteral() || value.isNumberLiteral()).map((value) => String(value.value));
    if (values.length) return [...new Set(values)];
    const parameter = checker.getSymbolAtLocation(node)?.valueDeclaration;
    if (parameter && ts.isParameter(parameter) && ts.isFunctionDeclaration(parameter.parent) && parameter.parent.name) {
      const fn = parameter.parent;
      const index = fn.parameters.indexOf(parameter);
      return calls.filter((call) => call.expression.getText() === fn.name.text)
        .flatMap((call) => call.arguments[index] && stringLiteral(call.arguments[index]) ? [call.arguments[index].text] : []);
    }
    // The API's job.state is unknown, but terminalPhase's switch bounds the reasons shown.
    for (const call of calls.filter((call) => call.expression.getText() === "terminalPhase" && call.arguments[0]?.getText() === node.getText())) {
      const fn = checker.getSymbolAtLocation(call.expression)?.valueDeclaration;
      const cases = [];
      if (fn) walk(fn, (child) => {
        if (ts.isCaseClause(child) && stringLiteral(child.expression)) cases.push(child.expression.text);
      });
      if (cases.length) return [...new Set(cases)];
    }
    return [];
  }
  function messages(node) {
    if (!node) return [];
    if (stringLiteral(node)) return [node.text];
    if (ts.isParenthesizedExpression(node) || ts.isAsExpression(node) || ts.isNonNullExpression(node)) return messages(node.expression);
    if (ts.isConditionalExpression(node)) return [...messages(node.whenTrue), ...messages(node.whenFalse)];
    if (ts.isBinaryExpression(node)) {
      if ([ts.SyntaxKind.BarBarToken, ts.SyntaxKind.QuestionQuestionToken].includes(node.operatorToken.kind)) {
        return [...messages(node.left), ...messages(node.right)];
      }
      if (node.operatorToken.kind === ts.SyntaxKind.PlusToken) {
        const left = finite(node.left), right = finite(node.right);
        assert.ok(left.length && right.length, `Unresolved customer message: ${node.getText()}`);
        return left.flatMap((a) => right.map((b) => a + b));
      }
    }
    if (ts.isTemplateExpression(node)) {
      const template = node.head.text + node.templateSpans.map((span) => placeholder(span.expression) + span.literal.text).join("");
      let expanded = [node.head.text];
      for (const span of node.templateSpans) expanded = expanded.flatMap((prefix) => finite(span.expression).map((value) => prefix + value + span.literal.text));
      return [template, ...expanded];
    }
    if (ts.isIdentifier(node)) return finite(node);
    return [];
  }
  function add(node, required = false) {
    const found = messages(node);
    if (required) assert.ok(found.length, `Unresolved customer error: ${relative(web, source.fileName)}: ${node?.getText()}`);
    for (const key of found) {
      if (!/[A-Za-z]/.test(key) || key.startsWith("#/")) continue;
      keys.set(key, `${relative(web, source.fileName)}:${source.getLineAndCharacterOfPosition(node.getStart()).line + 1}`);
    }
  }
  walk(source, (node) => {
    if (ts.isCallExpression(node)) {
      const name = node.expression.getText();
      if (["t", "tr", "setMessage", "setQuoteError", "setStorageError"].includes(name)) add(node.arguments[0]);
      if (name === "terminal" && node.arguments.length > 1) add(node.arguments[1], true);
    }
    if (ts.isNewExpression(node) && /(?:Error|PendingRead)$/.test(node.expression.getText())) add(node.arguments?.[0], true);
    if (ts.isPropertyAssignment(node) && ["error", "reason"].includes(node.name.getText())) add(node.initializer);
  });
  return keys;
}
const messagesByFile = new Map(paths.map((path) => [relative(web, path), collectMessages(program.getSourceFile(path))]));
const messages = new Map([...messagesByFile.values()].flatMap((keys) => [...keys]));

const bundle = await build({
  stdin: { resolveDir: web, loader: "ts", contents: `
    export { LANGS, hasEntry, setLang, tr } from "./src/i18n";
    export { CHECKOUT_KEYS, CHECKOUT_ROWS, CHECKOUT_DICTS } from "./src/i18n-ui/checkout";
    export { NATIVE_KEYS, NATIVE_ROWS } from "./src/i18n-ui/native";
  ` },
  bundle: true, format: "esm", platform: "node", write: false, logLevel: "silent",
});
globalThis.localStorage = { getItem: () => null, setItem() {} };
globalThis.document = { documentElement: {} };
const ui = await import(`data:text/javascript;base64,${Buffer.from(bundle.outputFiles[0].text).toString("base64")}`);

test("native message discovery covers nested helpers, errors, fallbacks and interpolated values", (t) => {
  for (const file of ["src/checkout.tsx", "src/native/body.ts", "src/native/client.ts", "src/native/orders.ts", "src/native/payment.ts", "src/native/view.tsx"]) {
    assert.ok(messagesByFile.get(file)?.size, `No customer messages discovered in ${file}`);
  }
  for (const key of [
    "Research checkout", "Pay {p} IMD and start research", "Open request {x}",
    "The Intake has no IMD quote for this request.", "The IMD approval did not succeed.",
    "The earlier request still needs confirmation on Ethereum. Check again before paying.",
    "Confirmation pending on Ethereum.", "Your confirmed order", "Payer",
    "{field} is required for research.", "Participant name is required for research.",
    "Follow-up question exceeds {QUESTION_MAX} characters; shorten it and try again.",
    "job-cancelled", "request-blocked", "awaiting-confirmations",
  ]) assert.ok(messages.has(key), `Scanner missed ${key}`);
  assert.ok(!messages.has("research-report"), "Protocol identifiers are not customer messages");
  t.diagnostic(`${messages.size} unique messages from ${paths.length} source files; ${languages.length} translated languages`);
});

test("checkout catalogue has unique keys and one complete aligned row per language", () => {
  assert.deepEqual(ui.LANGS.map(({ id }) => id).filter((id) => !["en", "en-NG"].includes(id)).sort(), [...languages].sort());
  assert.deepEqual(Object.keys(ui.CHECKOUT_ROWS).sort(), [...languages].sort());
  assert.equal(new Set(ui.CHECKOUT_KEYS).size, ui.CHECKOUT_KEYS.length);
  assert.ok(ui.CHECKOUT_KEYS.length > 0);
  for (const [name, keys, rows] of [["checkout", ui.CHECKOUT_KEYS, ui.CHECKOUT_ROWS], ["native", ui.NATIVE_KEYS, ui.NATIVE_ROWS]]) {
    for (const lang of languages) {
      assert.equal(rows[lang].length, keys.length, `${name}/${lang}: row alignment`);
      for (const [index, key] of keys.entries()) {
        const value = rows[lang][index];
        assert.equal(typeof value, "string", `${name}/${lang}: ${key}`);
        assert.ok(value.trim(), `${name}/${lang}: empty ${key}`);
        assert.deepEqual(placeholders(value), placeholders(key), `${name}/${lang}: ${key}`);
      }
    }
  }
});

for (const lang of languages) {
  test(`${lang}: every checkout/native customer string has a registered entry with its placeholders`, () => {
    ui.setLang(lang);
    const missing = [...messages].filter(([key]) => !ui.hasEntry(lang, key));
    assert.deepEqual(missing, [], `Missing ${lang} entries (key, source location)`);
    for (const [key, at] of messages) {
      const translated = ui.tr(key);
      assert.ok(translated.trim(), `${lang} ${at}: ${key}`);
      assert.deepEqual(placeholders(translated), placeholders(key), `${lang} ${at}: ${key}`);
    }
    // Check the real tr() lookup, not just presence in an unregistered new module.
    for (const key of ui.CHECKOUT_KEYS) {
      assert.equal(ui.tr(key), ui.CHECKOUT_DICTS[lang][key], `${lang}: registration of ${key}`);
      const values = Object.fromEntries(placeholders(key).map((token) => [token.slice(1, -1), `value:${token.slice(1, -1)}`]));
      const rendered = ui.tr(key, values);
      assert.deepEqual(placeholders(rendered), [], `${lang}: interpolation of ${key}`);
      for (const value of Object.values(values)) assert.ok(rendered.includes(value), `${lang}: lost ${value}`);
    }
  });
}

test("English and Nigerian English retain the original messages and interpolate their values", () => {
  for (const lang of ["en", "en-NG"]) {
    ui.setLang(lang);
    for (const key of messages.keys()) assert.equal(ui.tr(key), key);
    assert.equal(ui.tr("Pay {p} IMD and start research", { p: "0.5" }), "Pay 0.5 IMD and start research");
  }
});
