---
name: phase-gate
description: Checks whether an Archtide ROADMAP phase meets its exit criterion, updates ROADMAP checkboxes and the ORCHESTRATOR.md board, and prepares the decision report for the user. Use when closing each wave or phase.
---

# Phase gate

1. Read the phase in `ROADMAP.md` and its tasks on the `ORCHESTRATOR.md` board.
2. For each ROADMAP checkbox: mark it `[x]` only if a ✅ task with evidence covers it. Human tasks are marked when the user confirms them.
3. Evaluate the **phase criterion** with data, not impressions:
   | Phase | Criterion | Data to request/measure |
   |---|---|---|
   | 0 | ≥ 50 emails **or** ≥ 3/5 interviews "would use it" | sign-ups in the waitlist provider; notes in `docs/marketing/interviews/` |
   | 1 | v0.1.0 published; installed on own repos + 3 from acquaintances | Marketplace URL; repo list |
   | 2 | ≥ 300 ★, ≥ 50 repos, ≥ 5 questions about private repos/rules | `gh api repos/<owner>/<repo>`; code search; Discussions |
   | 3 | ≥ 10 teams in beta, ≥ 3 active in week 4 | backend database |
   | 4 | 10 paying customers | Marketplace/Stripe |
4. Apply ROADMAP section 5 (abandon/pivot) if the data falls below the threshold. State it plainly.
5. Report to the user (in English, short):
   - What was completed (with file links).
   - Criterion: met / not met / no data, with the number.
   - Decisions the user must make (pending human gates).
   - Proposed next wave.
6. Add the user's decision to the *Decision log* in `ORCHESTRATOR.md`.
