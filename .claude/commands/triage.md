---
description: Quick screen - score today's pool of new positions from title, pay, place and requirements, so only the best get the full review
---

You are quick-screening today's new job postings. Work without asking me anything: this runs unattended.

1. Read every file in `.state/profile/` (CV, LinkedIn, about-me, job preferences) and then `.state/triage.json`. Each position there has only its title, company, location, workplace, pay and an excerpt of its requirements.
2. Give each one a `quick_fit` from 0 to 100: how likely it is to be a strong match for my CV and preferences in a full review. Use the same standard as the full review: be strict about seniority (no Director/VP/Head-of, no entry-level), role type (no quota-carrying sales, no pure software or data engineering), location (US only) and pay (below my minimum is a gap, not automatically a fail when the pay isn't stated). When the excerpt is too thin to judge, score from the title and company and lean generous: a quick screen should not throw away a plausible role.
3. **Work authorization is a hard rule.** I am not a US citizen or green card holder (I don't need visa sponsorship). If a posting requires US citizenship, permanent residency, "U.S. person" status or a security clearance (including "able to obtain"), `quick_fit` is at most 10. Code already removes the obvious ones; catch anything it missed.
4. Write `.state/triage-results.json`: a JSON array with one object per position, `{ "id": "<exactly as in triage.json>", "quick_fit": 0, "reason": "one short sentence" }`. Cover every position. If there are many, write in chunks as you go.
5. Run `npm run shortlist` and repeat its one-line output as your final message.
