/**
 * Learning engine runner. `node server/learn.ts [--once] [--interval-ms=3600000] [--db=./imd-picks-data/knowledge.db]`
 * Each pass: settle every frozen prediction whose event has an ingested final result (settlePredictions), then score
 * the models on the same paired, chronological rows and record the evaluation (evaluateModels; promotion is withheld
 * below its minimum paired sample). It reads and writes only the knowledge DB that ingest.ts fills and the indexer
 * registers verified on-time reports into. It never changes a stored prediction.
 */
import path from "node:path";
import { openDb } from "./knowledge/store.ts";
import { evaluateModels, settlePredictions } from "./knowledge/track.ts";

const arg = (k: string, d: string) => process.argv.find((a) => a.startsWith(`--${k}=`))?.split("=")[1] ?? d;
const db = openDb(path.resolve(arg("db", process.env.KNOWLEDGE_DB ?? "imd-picks-data/knowledge.db")));
const pass = () => {
  const now = Date.now();
  try {
    const s = settlePredictions(db, now);
    const e = evaluateModels(db, now);
    console.log(new Date(now).toISOString(), "learn pass ok", JSON.stringify({ settle: s, evaluate: e }));
  } catch (x) { console.error(new Date(now).toISOString(), "learn pass failed (retrying next interval):", (x as Error).message); }
};
pass();
if (!process.argv.includes("--once")) setInterval(pass, Number(arg("interval-ms", "3600000")));
