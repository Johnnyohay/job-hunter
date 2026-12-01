// Cheap keyword pre-filter applied before any job reaches Claude.
// A job passes if its title matches any `include` term and no `exclude` term (whole words, case-insensitive).
// The real judgment (fit, seniority, preferences) happens in Claude against my Drive docs.
export const search = {
  include: [
    "deployment", "deployed", "strategy", "operations", "bizops", "business operations", "solutions",
    "customer success", "technical account", "implementation", "engagement manager", "program manager",
    "product operations", "gtm", "chief of staff", "ai",
    // Target segments from the job-targeting map: analytics/BI, revenue ops, account management, GTM.
    "analyst", "analytics", "business intelligence", "bi", "insights", "revenue operations", "revops",
    "sales operations", "account manager", "account management", "partner manager", "partnerships",
    "go to market", "enablement", "consultant", "forward deployed", "value engineer", "solutions consultant",
  ],
  exclude: [
    "intern", "internship", "software engineer", "data engineer", "recruiter", "counsel", "account executive",
    "director", "vice president", "vp", "principal",
  ],
  // A job passes if its location mentions any of these (whole words), or it has no location.
  // "Remote - USA" passes via "usa"; "Remote - Australia" does not. Empty = everywhere.
  // Order matters: the first match is preferred as a job's primary place.
  locations: ["boston", "massachusetts", "new york", "nyc", "united states", "usa", "us", "north america"],
  limits: {
    maxTriagedPerRun: 250, // new positions quick-screened per day (title, pay, place, requirements only)
    maxPerCompanyPerRun: 15, // so one big board (e.g. 300 Anduril roles) can't fill the day
    maxScoredPerRun: 50, // of those, the best this many get the full review (keeps the run inside my Claude plan)
    minQuickFit: 40, // a quick-screen score below this is recorded as "Not a fit" without the full review
    maxTailoredPerRun: 5, // default; "Max applications per day" in Job Preferences overrides
    minFit: 70, // default; "Minimum fit score" in Job Preferences overrides
  },
};
