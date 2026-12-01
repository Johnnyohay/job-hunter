// Hard eligibility rule: I am not a US citizen or green card holder, so a job that requires US citizenship,
// permanent residency, "U.S. person" status (export control) or a security clearance (which needs citizenship)
// is never a fit. Checked in code before Claude sees the job, so it costs nothing and can't be scored past.
// Only requirement phrasing counts: equal-opportunity text ("without regard to ... citizenship"), a clearance
// that is only "preferred" or "a plus", familiarity with ITAR, and "authorized to work in the US" don't.

const RULES: [RegExp, string][] = [
  [/\b(u\.?\s?s\.?|united states|american)\s+citizens?(hip)?\b/i, "US citizenship"],
  [/\b(green card|lawful permanent resident|permanent residen(t|cy))\b/i, "green card / permanent residency"],
  [/\b(u\.?\s?s\.?|united states)\s+persons?\b/i, "U.S. person status (export control)"],
  [/\b(security|secret|ts\s*\/\s*sci|dod|government|federal|public trust|top secret)\s+clearances?\b/i, "security clearance"],
  [/\bclearances?\s+(is\s+|are\s+)?(required|needed|eligib)/i, "security clearance"],
  [/\b(top secret|ts\s*\/\s*sci|polygraph)\b/i, "security clearance"],
  [/\bitar\b/i, "ITAR (export control)"],
];

/** The clause around a mention: mentions here aren't a requirement. */
const NOT_REQUIRED = /\b(preferred|a plus|plus\b|bonus|nice to have|desired|desirable|not required|if required|may be required|helpful|familiar\w*|knowledge of|experience with|frameworks?)\b/i;
const BOILERPLATE = /\b(without regard|regardless|on the basis of|based on|because of|discriminat\w*|protected (veteran|class|characteristic)|equal (employment )?opportunity|eeo|privacy|personal (data|information)|we collect|protection act|know your rights|poster|for [\w\s]{0,30}roles)\b/i;

export interface Restriction { reason: string; quote: string }

/** The clause holding position `i`: bounded by line breaks, bullets, semicolons and sentence ends (not "U.S."). */
function clause(text: string, i: number, len: number): string {
  const stop = /\n|•|;|(?<!\b[A-Z])\.\s/g;
  let start = 0;
  for (const m of text.slice(Math.max(0, i - 400), i).matchAll(stop)) start = Math.max(0, i - 400) + m.index + m[0].length;
  const rest = text.slice(i + len, i + len + 400);
  const end = rest.search(/\n|•|;|(?<!\b[A-Z])\.\s/);
  return text.slice(start, i + len + (end < 0 ? rest.length : end)).replace(/\s+/g, " ").trim();
}

/** Why this posting is closed to me, with the clause that says so; undefined if nothing found. */
export function restriction(text: string): Restriction | undefined {
  for (const [re, reason] of RULES) {
    for (const m of text.matchAll(new RegExp(re.source, re.flags + "g"))) {
      const c = clause(text, m.index, m[0].length);
      if (BOILERPLATE.test(c)) continue;
      // A soft mention ("clearance preferred") is left to Claude; a hard one for citizenship is never soft.
      if (NOT_REQUIRED.test(c) && !/\b(required|must|only)\b/i.test(c.replace(/\b(not|if|may be) required/gi, ""))) continue;
      if (reason.startsWith("ITAR") && !/\b(required|must|subject to|person|citizen)/i.test(c)) continue;
      return { reason, quote: c.slice(0, 240) };
    }
  }
  return undefined;
}
