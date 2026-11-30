---
name: code-milestone
description: Code a milestone PR of docs/plan.md once its plan PR is merged - create the branch from the latest dev, code the approved plan, pick the small choices outside the plan and list them in the PR (G23), run the full check and spec-reviewer until no defect is left with check-and-push, and open the PR with the tables of Claude's choices and new texts. Use when the user asks to code a milestone PR from its approved plan, or says "code M… theo plan".
argument-hint: "[PR id of docs/plan.md, merged plan PR, branch name, Lead notes]"
---

# Code a milestone PR

The rules live in `CLAUDE.md` ("How to work here", "Things Claude gets wrong", **Git** and **Check**) and in `docs/decisions.md` (G15, G18, G22, G23, G24, G29, G30). Follow them as written there; this skill only gives the order of the steps. If a rule here and in `CLAUDE.md` ever disagree, `CLAUDE.md` wins. Calling this skill is the user's request to commit, push and open the PR of this work with `check-and-push`; it is not a request to merge it.

PR and notes from the user: $ARGUMENTS

## Steps

1. **Branch.** Check that the plan PR the user named is merged (`gh pr view <n> --json state`); if not, stop and tell the user. Then use the `new-branch` skill with the name the user gave; with no name, ask for one.
2. **Read the approved plan** from the new branch: the PR's section of `docs/plan.md`, the parts of `docs/spec.md` and `docs/test-scenarios.md` it builds (its BR, AC, CN and scenario ids), and `docs/decisions.md`. Do not rely on a copy read earlier in the session, and do not copy docs to the scratchpad (G28). Note the highest B id.
3. **Code the plan**, with the tests of each acceptance criterion it builds and the "How run" of its scenarios.
   - **Small choices outside the plan** (G23): a point the spec does not say or an ordinary technical choice the plan does not give: pick the option you propose, do not ask mid-way, record it in `docs/decisions.md` as "Claude's choice" and keep it for the table of step 5.
   - **Stop and ask the Lead** (2–3 options) only in the cases of G23: a database table or column outside the plan, a write to Supabase's own tables, a rule about money, a secret, a deploy or anything that cannot be undone, or a change to a decision the Lead has already settled.
4. **Check and push** with the `check-and-push` skill: the full check, and `spec-reviewer` until no defect is left (G22, code PR).
5. **The PR** (opened by `check-and-push` with `open-pr`) has, besides every section of the template:
   - a table of Claude's choices (G23): `#`, the point, Claude's choice, other options;
   - a table of the new texts the screens show, in Vietnamese and English;
   - under "Not checked": the preview has not been tried yet.
6. **Report** to the user in Vietnamese, as step 8 of `check-and-push` says. When the Lead tries the preview, give the steps of "Trying the preview" of `docs/plan.md` one at a time and wait for each result (G24).

Never merge, approve or enable auto-merge. Merging is the user's call, and hooks block it.
