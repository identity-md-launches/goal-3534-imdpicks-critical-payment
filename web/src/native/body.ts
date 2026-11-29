import type { Game } from "../games";
import { languageLine, REPORT_LANGS } from "../orders";
import { QUESTION_MAX } from "../prefs";
import { BRIEF_VERSION } from "../predict";
import { REPORT_SCHEMA } from "../engine/report";

const OBJECTIVE_MAX = 8_000;
const BODY_MAX_BYTES = 16_384;
const oneLine = (s: string) => s.replace(/\s+/g, " ").trim();
// Catalogue templates (web/src/i18n-ui/checkout.ts). The English message is the template with its values filled.
const OBJECTIVE_LIMIT = "Research objective exceeds {OBJECTIVE_MAX} characters ({objective_length}); shorten the question, feedback or selection details. No events were dropped.";
const BYTES_LIMIT = "Research job body exceeds {BODY_MAX_BYTES} UTF-8 bytes ({bytes}); shorten the question, feedback or selection details. No events were dropped.";

/**
 * A protocol size limit error. `message` is the English text; `template` and `values` let the page
 * translate it with t(template, values), since a message containing numbers never matches a catalogue key.
 */
export class NativeBodyLimitError extends RangeError {
  readonly template: string;
  readonly values: Record<string, number>;
  constructor(template: string, values: Record<string, number>) {
    super(Object.entries(values).reduce((text, [key, value]) => text.split(`{${key}}`).join(String(value)), template));
    this.name = "RangeError";
    this.template = template;
    this.values = values;
  }
}

function requiredLine(value: string, field: string): string {
  const line = oneLine(value);
  if (!line) throw new Error(`${field} is required for research.`);
  return line;
}

/** Keep the line read by eventsOf, purchasedEventIds and selectionIdOfBody intact. */
function eventLine(g: Game, index: number): string {
  const league = requiredLine(g.league.name, "Event league");
  const label = requiredLine(g.label, "Event label");
  if (league.includes("]") || /(?:^| )(?:\||—) starts(?: |$)/.test(label)) {
    throw new Error("Event league or label contains a reserved event delimiter.");
  }
  if (!/^[a-z0-9.-]+\/[a-z0-9.-]+$/i.test(g.league.path) || !/^[a-z0-9._-]+$/i.test(g.espnId)) {
    throw new Error("A valid league path and ESPN event ID are required for every event.");
  }
  const start = Date.parse(g.start);
  if (!Number.isFinite(start)) throw new Error("Every selected event needs a valid start time.");
  // Game currently supplies names and sides, not participant IDs. Never manufacture those IDs.
  const participants = g.competitors.map((c) => ({ name: requiredLine(c.name, "Participant name"), ...(c.side ? { side: c.side } : {}) }));
  const parts = [
    `${index + 1}. [${league}] ${label} | starts ${new Date(start).toISOString()} | espn ${g.league.path} ${g.espnId}`,
    `participants ${JSON.stringify(participants)}`,
  ];
  const o = g.odds;
  if (o) {
    const prices = (["away", "home", "draw"] as const).flatMap((side) => {
      const value = o[side];
      if (value === undefined) return [];
      if (!Number.isFinite(value) || value === 0) throw new Error("Supplied American odds must be finite and nonzero.");
      return [`${side} ${value > 0 ? "+" : ""}${value}`];
    });
    if (prices.length) parts.push(`book ${requiredLine(o.provider, "Odds provider")}: ${prices.join(" ")}`);
    if (o.details) parts.push(oneLine(o.details));
    if (o.overUnder !== undefined) {
      if (!Number.isFinite(o.overUnder)) throw new Error("Supplied total must be finite.");
      parts.push(`total ${o.overUnder}`);
    }
  }
  return parts.join(" | ");
}

/**
 * Compact job.open input for one direct Intake purchase. No payment or delivery is asserted here.
 * Whitespace is normalized to preserve the legacy one-line follow-up identity; text is never truncated.
 * Throws on invalid selections, a question over QUESTION_MAX, or either protocol size limit.
 * Character limits use UTF-16 length, as the existing question control does (conservative for Unicode).
 */
export function nativeJobBody(games: Game[], question = "", feedback = "", lang = "en"): string {
  if (games.length < 1 || games.length > 14) throw new RangeError("Select 1–14 events for one research job.");
  const q = oneLine(question);
  if (q.length > QUESTION_MAX) throw new RangeError(`Follow-up question exceeds ${QUESTION_MAX} characters; shorten it and try again.`);
  const history = oneLine(feedback);
  const sorted = [...games].sort((a, b) => a.key < b.key ? -1 : a.key > b.key ? 1 : 0);
  if (sorted.some((g) => !g.key) || new Set(sorted.map((g) => g.key)).size !== sorted.length || new Set(sorted.map((g) => g.espnId)).size !== sorted.length) {
    throw new Error("Every selected event needs a unique key and ESPN event ID; remove duplicate selections.");
  }
  const lines = sorted.map(eventLine);
  // Unknown language codes retain the legacy English fallback, including inherited object keys.
  const translation = Object.hasOwn(REPORT_LANGS, lang) ? languageLine(lang) : "";
  const outputs = [
    { name: "report", path: "artifacts/report.md", mediaType: "text/markdown" },
    { name: "report-json", path: "artifacts/report.json", mediaType: "application/json" },
  ];
  if (translation) outputs.push({ name: "report-en", path: "artifacts/report.en.md", mediaType: "text/markdown" });
  const objective = [
    `IMD PICKS slip of ${sorted.length} event${sorted.length === 1 ? "" : "s"}. Research each independently. Estimate independent probabilities and uncertainty intervals without anchoring on bookmaker odds. Never guarantee a result.`,
    "Seek sport specialists, statistical analysis and independent critical review. Record only agents who actually participated, their roles/models, disagreements and checks not done; do not promise a headcount or completion time.",
    "Evaluate form, opponent quality, styles, injuries, lineups, tactics, rest, travel, weather and relevant sport-specific factors (e.g. UFC paths to victory, starting goalies/pitchers, tennis surface). Weigh supporting evidence, opposing arguments, risks and correlation. Avoid favourite, underdog or reputation bias; calibrate only on verified earlier settled outcomes.",
    "Find and verify at least 5 reliable sources, preferring official leagues/teams, injury reports, statistics and reputable reporting. Attach citation URLs and access timestamps to individual claims in Markdown and in supporting/opposing/risks strings, with matching sources entries. State missing, stale or conflicting evidence; never invent citations to meet a quota.",
    "Funding: one job at the displayed Intake price, covering all selected events.",
    `Write artifacts/report.md and artifacts/report.json. JSON bundle (exactly one entry per selected event, none omitted): {schema:"${REPORT_SCHEMA}",briefVersion:"${BRIEF_VERSION}",reports:[{schema:"${REPORT_SCHEMA}",reportId,modelVersion,createdAt,event:{id:"<sport>:espn:<event id>",sport,name,start,participants:[{id:"<sport>:espn:<participant id>",name}]},markets:[{id,kind:"moneyline"|"1x2"|"spread"|"total"|"team-total"|"btts"|"method"|"round"|"distance"|"player"|"other",label,line,settlement,outcomes:[{id,label,p,interval:[low,high],price:{decimal,book,observedAt}}],mostLikely,bestValue,confidence:"low"|"medium"|"high",evidenceQuality:"weak"|"moderate"|"strong",verdict:"pick"|"lean"|"no-pick"|"probability-only",supporting:[],opposing:[],risks:[]}],sources:[{url,fetchedAt,kind}],agents:[{role,model,participated,summary}],timing:"pre-event"|"late",disclaimer}]}.`,
    "Use the supplied event IDs, starts and participants; verify participant ESPN IDs from sources. Use actual report/model identifiers and research timestamps; do not invent IDs, odds or research facts. Explain missing identifiers/evidence. Omit deliveredAt: only confirmed IMD delivery can establish it. Mark research after the event starts as late; pre-event research is not proof of timely delivery.",
    "Include at least one analysed market per event with all outcomes (at least two), p in [0,1] summing to 1, and 0<=low<=p<=high<=1. Give exact settlement rules, opposing arguments and risks. Outcome IDs identify participants, draw, over/under or verified market outcomes. Separate mostLikely (highest p) from bestValue (positive EV outcome ID or null).",
    "Research other markets when evidence permits. Input odds are American and lack observation times; reverify prices with book and timestamp. Omit price when unavailable; use probability-only or no-pick and no EV/edge/no-vig. A pick needs positive EV (p*decimal-1) and at least moderate evidence; no-vig needs all prices at the same book/time. Use no-pick for insufficient evidence or no edge, and explain uncertainty.",
    ...(translation ? [translation, "The English companion is artifacts/report.en.md."] : []),
    ...(history ? [`Historical feedback supplied for verification (use only verified earlier outcomes to assess bias): ${history}`] : []),
    ...(q ? [`Follow-up question from the customer: ${q}`, "Answer the follow-up in report.md and report.json as followUp, and in any declared translation."] : []),
    "Events:", ...lines,
  ].join("\n");
  if (objective.length > OBJECTIVE_MAX) {
    throw new NativeBodyLimitError(OBJECTIVE_LIMIT, { OBJECTIVE_MAX, objective_length: objective.length });
  }
  const body = JSON.stringify({ skill: "research-report", objective, outputs, minCitations: 5, github: false });
  const bytes = new TextEncoder().encode(body).byteLength;
  if (bytes < 1 || bytes > BODY_MAX_BYTES) {
    throw new NativeBodyLimitError(BYTES_LIMIT, { BODY_MAX_BYTES, bytes });
  }
  return body;
}
