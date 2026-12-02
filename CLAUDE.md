# Archtide

Open-source GitHub Action that draws the repo's architecture in the README and comments on every PR with the dependency changes. Future paid plan: a GitHub App with architecture rules that block PRs.

- What to build and in which order: `ROADMAP.md`
- How the work is coordinated (waves, board, human gates): `ORCHESTRATOR.md`
- Agent roles: `.claude/agents/` · Conventions and type contract: `.claude/skills/archtide-conventions/SKILL.md`

Rules for every agent or worker:
- **Everything is written in English**: code, comments, docs, research, marketing copy, reports.
- Edit only the files your task declares as yours.
- You run unattended: nobody can answer permission prompts. Create and edit files with the Write/Edit tools, never with heredocs, `cat >`, `echo >` or shell loops. Keep shell commands simple (`npm …`, `git …`, `node script.js`).
- Never push, publish, buy anything or post on social media: the user does that.
- Before saying "done", run the verification (`npm test`, `npm run build`, `npm run lint`) and paste the output in your report.
