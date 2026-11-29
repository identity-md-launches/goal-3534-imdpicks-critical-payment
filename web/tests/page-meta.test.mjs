import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const html = readFileSync(new URL("../index.html", import.meta.url), "utf8");

function attribute(tagName, key, value, attributeName) {
  const tags = [...html.matchAll(new RegExp(`<${tagName}\\b[^>]*>`, "gi"))]
    .map(([tag]) => Object.fromEntries(
      [...tag.matchAll(/([\w:-]+)\s*=\s*(["'])(.*?)\2/g)]
        .map(([, name, , content]) => [name, content]),
    ))
    .filter((attrs) => attrs[key] === value);
  assert.equal(tags.length, 1, `Expected exactly one ${value} tag`);
  assert.ok(tags[0][attributeName], `Missing ${attributeName} on ${value}`);
  return tags[0][attributeName];
}

for (const [key, name] of [
  ["name", "description"],
  ["property", "og:description"],
  ["name", "twitter:description"],
]) {
  test(`${name} omits escrow tiers and release availability claims`, () => {
    const content = attribute("meta", key, name, "content");
    assert.doesNotMatch(content, /\b\d+(?:\.\d+)?\s*IMD\b/i);
    assert.doesNotMatch(content, /\b(?:1\s*[-–—]\s*4|5\s*[-–—]\s*9|10\s*[-–—]\s*14)\b/);
    assert.doesNotMatch(content, /\b(?:paused|open|authorized)\b/i);
  });

  test(`${name} explains native payment and qualified research`, () => {
    const content = attribute("meta", key, name, "content");
    for (const expected of [
      /select games/i,
      /pay in IMD through IMD\.fun/,
      /Intake's quoted price/,
      /plus Ethereum gas/,
      /Swarm researches/,
      /receive a report with probability estimates and cited sources/,
      /analysis, not a guarantee/i,
    ]) assert.match(content, expected);
  });
}

test("canonical URL identifies the production site", () => {
  assert.equal(attribute("link", "rel", "canonical", "href"), "https://imdpicks.com/");
});

test("Open Graph URL identifies the production site", () => {
  assert.equal(attribute("meta", "property", "og:url", "content"), "https://imdpicks.com/");
});
