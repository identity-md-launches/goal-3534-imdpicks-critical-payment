// Offline interface fixture while the production native body is supplied by its owning item.
import type { Game } from "../../../src/games";
import { jobBody } from "../../../src/orders";

export function nativeJobBody(games: Game[], question?: string, feedback?: string, lang?: string): string {
  const input = JSON.parse(jobBody(games, question, feedback, lang).body) as { skill: string; objective: string };
  input.objective = input.objective.split("\n").filter((line) => !line.startsWith("Funding:")).join("\n");
  return JSON.stringify(input);
}
