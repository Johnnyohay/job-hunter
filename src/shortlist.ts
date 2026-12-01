// Between the quick screen and the full review: reads Claude's quick scores (.state/triage-results.json) and
// writes the best positions, with full descriptions, to .state/candidates.json for the full review.
// Positions that scored below minQuickFit are recorded as "Not a fit" by `npm run record` (.state/screened.json).
// Positions that scored well but missed today's cut, or weren't screened, are left untracked: tomorrow's run
// picks them up again. Usage: npm run shortlist
import { readFileSync, writeFileSync } from "node:fs";
import { STATE } from "./env.ts";
import { search } from "./filter.ts";
import type { Job } from "./types.ts";

export interface Screened { id: string; quick_fit: number; reason: string }

const read = <T>(file: string): T => JSON.parse(readFileSync(`${STATE}/${file}`, "utf8"));

const pool = read<Job[]>("pool.json");
const scores = new Map(read<Screened[]>("triage-results.json").filter((s) => Number.isFinite(s.quick_fit)).map((s) => [s.id, s]));
const unknown = [...scores.keys()].filter((id) => !pool.some((j) => j.id === id));

const { minQuickFit, maxScoredPerRun } = search.limits;
const ranked = pool.filter((j) => (scores.get(j.id)?.quick_fit ?? -1) >= minQuickFit)
  .sort((a, b) => scores.get(b.id)!.quick_fit - scores.get(a.id)!.quick_fit);
const candidates = ranked.slice(0, maxScoredPerRun);
const screened = pool.filter((j) => scores.has(j.id) && scores.get(j.id)!.quick_fit < minQuickFit).map((j) => scores.get(j.id)!);
const unscreened = pool.filter((j) => !scores.has(j.id)).length;

writeFileSync(`${STATE}/candidates.json`, JSON.stringify(candidates, null, 2));
writeFileSync(`${STATE}/screened.json`, JSON.stringify(screened, null, 2));
const carried = ranked.length - candidates.length + unscreened;
writeFileSync(`${STATE}/carried.txt`, String(carried));
console.log(`${pool.length} positions, ${scores.size} quick-screened: ${candidates.length} go to the full review, ` +
  `${screened.length} below ${minQuickFit} (recorded as not a fit), ${carried} carried to tomorrow` +
  (unscreened ? ` (${unscreened} weren't screened)` : "") + (unknown.length ? `. Ignored ${unknown.length} unknown ids.` : "."));
