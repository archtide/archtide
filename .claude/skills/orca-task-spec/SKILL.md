---
name: orca-task-spec
description: Template and rules for the Archtide orchestrator to write self-contained Orca worker specs. Use before every `orca orchestration worker-start`.
---

# Writing a worker spec

Save each spec in `.orca/specs/<ID>.md` and launch it with `--spec-file`. The worker does not see this conversation: the spec must stand on its own. Write it in English.

## Template

```markdown
# <ID> — <short title>

(You are launched as the `<agent>` agent: no need to restate the role. Follow the skills your agent file lists.)
Product context: `CLAUDE.md` and Phase <N> of `ROADMAP.md`. Write everything in English.

## Goal
<one or two sentences: what exists when done that did not exist before>

## Scope
- <concrete step 1>
- <concrete step 2>

## Ownership
You may create/edit ONLY: <globs>.
Do not touch: <relevant shared files>. If you need them, use `ask`.

## Contract
<types/signatures/formats to respect or produce; reference the archtide-conventions skill>

## Deliverable and evidence
- <deliverable file(s)>
- Evidence: <commands that must pass, with their output in the report>

## Constraints
- Do not push, publish or install global tools.
- If a check fails and you cannot fix it within your scope, report it: it is a result, not a task failure.
```

## Rules
- A task fits in one worker session (≈ 1–3 h of human work). Otherwise, split it.
- Ownership is disjoint from every other active worker in the same wave.
- For research tasks, evidence is linked sources (URL + access date).
- For UI, evidence is a Playwright screenshot at 375 px and 1280 px.
- Update the board in `ORCHESTRATOR.md` (status 🔄 + dispatch id) as soon as `worker-start` returns its receipt.
