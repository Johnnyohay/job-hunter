// Step 1 of the daily run (scripts/run-daily.sh): pulls my profile from Drive and the new jobs into .state/.
// Then: Claude quick-screens the pool (.claude/commands/triage.md), `npm run shortlist` picks the best for a full
// review, Claude scores those (.claude/commands/daily.md) and `npm run record` writes everything back.
// Usage: npm run fetch [-- --dry-run]
import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { STATE } from "./env.ts";
import { restriction } from "./eligibility.ts";
import { passesPrefilter, search } from "./filter.ts";
import { loadCompanies, loadProfile, loadTargets } from "./profile.ts";
import { fetchBoard, fetchJobUrl } from "./sources.ts";
import { readTracker, today } from "./tracker.ts";
import type { Job } from "./types.ts";

export interface RunInfo {
  date: string;
  minFit: number;
  maxTailored: number;
  trackerId: string;
  applicationsFolderId: string;
}

const dryRun = process.argv.includes("--dry-run");

/** Same company + same title (ignoring case, punctuation and bracketed notes like "(Remote)") = same position. */
export const roleKey = (company: string, title: string) =>
  `${company} | ${title.replace(/\([^)]*\)|\[[^\]]*\]/g, " ")}`.toLowerCase().replace(/[^a-z0-9|]+/g, " ").trim();

async function main() {
  const profile = await loadProfile();
  const rows = await readTracker(profile.trackerId);
  const tracked = new Set(rows.map((r) => r["Job ID"]));
  const trackedRoles = new Set(rows.filter((r) => r.Company && r.Title).map((r) => roleKey(r.Company!, r.Title!)));

  // Collect: every watched company's board, plus the specific positions I listed.
  const companies = await loadCompanies(profile);
  const boards = await Promise.allSettled(companies.map(fetchBoard));
  const errors: string[] = [];
  const boardJobs = boards.flatMap((b, i) => {
    if (b.status === "fulfilled") return b.value;
    errors.push(`${companies[i].company}: ${b.reason}`);
    return [];
  });
  const targets = await Promise.allSettled(
    (await loadTargets(profile)).filter((t) => !tracked.has(`manual:${t.url}`)).map((t) => fetchJobUrl(t.url, t.company, t.title)),
  );
  const targetJobs = targets.flatMap((t) => (t.status === "fulfilled" ? [t.value] : (errors.push(String(t.reason)), [])));

  // Screen: new jobs only; listed positions skip the keyword filter.
  // A position counts once: the same company + title reposted on another day, or posted once per city,
  // is noise. Reposts of a tracked role are dropped; same-role postings in one run merge their locations.
  const fresh = (j: Job) => !tracked.has(j.id) && !trackedRoles.has(roleKey(j.company, j.title));
  const byRole = new Map<string, Job>();
  for (const j of [
    ...targetJobs.filter(fresh),
    ...boardJobs.filter(fresh).filter((j) => passesPrefilter(j))
      .sort((a, b) => (b.postedAt ?? "").localeCompare(a.postedAt ?? "")),
  ]) {
    const k = roleKey(j.company, j.title);
    const kept = byRole.get(k);
    if (!kept) byRole.set(k, { ...j });
    else if (j.location && !kept.location.includes(j.location)) kept.location = [kept.location, j.location].filter(Boolean).join(" / ");
  }
  // Hard rule: jobs that need US citizenship, a green card, U.S. person status or a clearance are never a fit.
  const restricted: (Job & { restriction: string; quote: string })[] = [];
  const eligible: Job[] = [];
  for (const j of byRole.values()) {
    const r = restriction(`${j.title}\n${j.description}`);
    if (r) restricted.push({ ...j, description: "", restriction: r.reason, quote: r.quote });
    else eligible.push(j);
  }
  const pool = spread(eligible, search.limits.maxPerCompanyPerRun).slice(0, search.limits.maxTriagedPerRun);
  const backlog = eligible.length - pool.length;

  console.log(`${companies.length} companies, ${boardJobs.length} open jobs, ${targetJobs.length} listed positions -> ` +
    `${byRole.size} new positions: ${restricted.length} need US citizenship/green card/clearance (skipped), ` +
    `${pool.length} to quick-screen today, ${backlog} waiting for later runs`);
  for (const e of errors) console.log(`  problem: ${e}`);
  if (dryRun) {
    for (const j of pool) console.log(`  would screen: ${j.company} | ${j.title} | ${j.location}`);
    return;
  }

  rmSync(STATE, { recursive: true, force: true });
  mkdirSync(`${STATE}/profile`, { recursive: true });
  mkdirSync(`${STATE}/materials`, { recursive: true });
  if (profile.cvPdf) writeFileSync(`${STATE}/profile/CV.pdf`, profile.cvPdf);
  if (profile.cvText) writeFileSync(`${STATE}/profile/CV.txt`, profile.cvText);
  if (profile.linkedinPdf) writeFileSync(`${STATE}/profile/LinkedIn.pdf`, profile.linkedinPdf);
  writeFileSync(`${STATE}/profile/about-me.txt`, profile.aboutMe || "(empty)");
  writeFileSync(`${STATE}/profile/job-preferences.txt`, profile.preferences);

  const run: RunInfo = {
    date: today(),
    minFit: profile.minFit ?? search.limits.minFit,
    maxTailored: profile.maxPerDay ?? search.limits.maxTailoredPerRun,
    trackerId: profile.trackerId,
    applicationsFolderId: profile.applicationsFolderId,
  };
  writeFileSync(`${STATE}/run.json`, JSON.stringify(run, null, 2));
  writeFileSync(`${STATE}/pool.json`, JSON.stringify(pool.map((j) => ({ ...j, description: j.description.slice(0, 15000) }))));
  // What Claude reads for the quick screen: the facts plus the part of the posting that states requirements.
  writeFileSync(`${STATE}/triage.json`, JSON.stringify(pool.map((j) => ({
    id: j.id, company: j.company, title: j.title, location: j.location, workplace: j.workplace,
    pay: j.compensation, requirements: requirements(j.description),
  })), null, 1));
  writeFileSync(`${STATE}/restricted.json`, JSON.stringify(restricted, null, 2));
  writeFileSync(`${STATE}/backlog.txt`, String(backlog));
  if (errors.length) writeFileSync(`${STATE}/fetch-problems.txt`, errors.join("\n"));
  console.log(`Wrote ${STATE}/triage.json and ${STATE}/profile/. Minimum fit ${run.minFit}, up to ${run.maxTailored} to prepare.`);
}

/** Newest first, at most `cap` per company, interleaved so one big board can't fill the day. */
function spread(jobs: Job[], cap: number): Job[] {
  const byCompany = new Map<string, Job[]>();
  for (const j of jobs) byCompany.set(j.company, [...(byCompany.get(j.company) ?? []), j]);
  const queues = [...byCompany.values()].map((q) => q.slice(0, cap));
  const out: Job[] = [];
  for (let i = 0; queues.some((q) => i < q.length); i++) for (const q of queues) if (i < q.length) out.push(q[i]);
  return out;
}

/** About 900 characters of a posting, taken from its requirements section when it has one (not the company intro). */
function requirements(text: string): string {
  const at = text.search(/\n[^\n]{0,40}(requirements|qualifications|what you('|’)ll bring|you (have|bring|are)|about you|you might be|what we('|’)re looking for|what you need)/i);
  const from = at > 0 ? at : 0;
  return text.slice(from, from + 900).replace(/\s+/g, " ").trim();
}

main().catch((e) => {
  console.error(e instanceof Error ? e.message : e);
  process.exit(1);
});
