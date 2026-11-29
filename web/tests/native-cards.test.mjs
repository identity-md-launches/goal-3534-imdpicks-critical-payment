// Offline rendering regressions. No network, payment, wallet or delivery is exercised.
import test from "node:test";
import assert from "node:assert/strict";
import { build } from "esbuild";
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { games, fetched } from "./fixtures/native-cards/games.mjs";
const web = fileURLToPath(new URL("..", import.meta.url));
const scratch = join(web, "../test/scratch/native-cards");
mkdirSync(scratch, { recursive: true });
const bundle = await build({
  stdin: { contents: `export { ReportView, reportLangOf } from "./src/pages";
    export { nativeJobBody } from "./src/native/body"; export { leagueByName } from "./src/games";
    export { jsx } from "react/jsx-runtime"; export { renderToStaticMarkup } from "react-dom/server";`, resolveDir: web, loader: "ts" },
  bundle: true, platform: "node", format: "esm", jsx: "automatic", write: false, logLevel: "silent",
  alias: { "react-dom/server": join(web, "node_modules/react-dom/server.browser.js") },
});
const file = join(mkdtempSync(join(scratch, "render-")), "bundle.mjs");
writeFileSync(file, bundle.outputFiles[0].text);
globalThis.fetch = () => { throw new Error("Network forbidden in native card tests"); };
const ui = await import(pathToFileURL(file).href);
const render = (f) => ui.renderToStaticMarkup(ui.jsx(ui.ReportView, { f, events: [], title: "Offline report", requestId: "offline-card-fixture" }));
const card = (f) => render(f).split('<li class="card pick">')[1];

for (const game of games) {
  test(`${game.verdict}: ReportView shows probabilities, research, risks and five sources`, () => {
    const html = card(fetched(game));
    assert.match(html, /class="cmp"/);
    assert.match(html, /62\.0%/); assert.match(html, /55\.0%/);
    assert.match(html, /Home/); assert.match(html, /Away/); assert.match(html, /38(?:\.0)?%/);
    assert.match(html, /64%/); assert.match(html, /medium/);
    for (const [name, url] of [["stats", "https://example.com/stats"], ["schedule", "http://example.com/schedule"], ["injury", "https://example.com/injury"]]) {
      assert.ok(html.includes(`href="${url}" target="_blank" rel="noreferrer">${name}</a>`), `${name} must be an anchor`);
      assert.ok(!html.includes(`[${name}](`));
    }
    assert.match(html, />Risks</); assert.doesNotMatch(html, /href="javascript:|<script>/);
    assert.equal((html.match(/href="https:\/\/example.com\/source-\d"/g) ?? []).length, 5);
    assert.doesNotMatch(html, /Void/);
    if (game.verdict !== "pick") assert.doesNotMatch(html, /<dt>Result<\/dt>|class="league"/);
    else assert.match(html, /class="league">NBA/);
  });
}
test("a no-pick without any probabilities does not invent a comparison", () => {
  assert.doesNotMatch(card(fetched({ label: "No evidence", verdict: "no-pick" })), /class="cmp"|<dt>Result<\/dt>/);
});
test("one available estimate remains visible without inventing the other", () => {
  for (const field of ["probability", "bookmakerProbability"]) {
    const html = card(fetched({ label: "One estimate", verdict: "no-pick", [field]: 0 }));
    assert.match(html, /class="cmp"/); assert.match(html, /0\.0%/); assert.match(html, /n\/a/);
  }
});
test("verified manifest recovery accurately names report.md, not a separate predictions file", () => {
  const f = { ...fetched(games[1]), artifacts: [], textOk: true, jsonSource: "embedded" };
  assert.match(render(f), /predictions were recovered from the verified report\.md/);
  assert.match(render(f), /No separate predictions file was delivered\./);
  assert.doesNotMatch(render(f), /predictions below match the hash that manifest declares for their file/);
});
test("unverified embedded predictions retain the warning rather than a recovery assurance", () => {
  const html = render({ ...fetched(games[1]), artifacts: [], jsonSource: "embedded", hashOk: false, jsonOk: false });
  assert.match(html, /Warning: the report does not match/);
  assert.doesNotMatch(html, /predictions were recovered/);
});
test("report language comes from nativeJobBody's JSON objective and legacy plain text", () => {
  const game = { key: "nba-401", league: ui.leagueByName("NBA"), label: "Away at Home", start: "2030-04-01T12:00:00Z", espnId: "401", competitors: [{ name: "Home", side: "home" }, { name: "Away", side: "away" }] };
  for (const lang of ["ja", "pt", "en-NG", "en"]) {
    const body = ui.nativeJobBody([game], "", "", lang);
    assert.equal(ui.reportLangOf(body), lang);
  }
  assert.equal(ui.reportLangOf("Report language: Japanese (ja)\nEvents:"), "ja");
  assert.equal(ui.reportLangOf(JSON.stringify({ objective: "No language", note: "Report language: Japanese (ja)" })), "en");
  for (const body of ["", "not JSON", "null", '{"objective":42}']) assert.equal(ui.reportLangOf(body), "en");
});
test("confirmed historical spending is explicitly limited to earlier orders", () => {
  const src = readFileSync(join(web, "src/pages.tsx"), "utf8");
  assert.match(src, /t\("IMD spent on earlier orders, confirmed"\)/);
  assert.doesNotMatch(src, /t\("Total IMD spent here, confirmed"\)/);
});
