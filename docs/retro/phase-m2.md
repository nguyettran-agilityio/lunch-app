# Retro: milestone M2, the shop's setup and the customer's menu (PR #87 to #99)

M2 built the shop's Dishes and Build-your-own rules screens, the Days and Settings screens, the Buildings screen, and the customer's week, day menu and plate builder on real data, then fixed two interface defects the Lead found on the preview (the loading frame and the dimmed Save). Written on 2026-11-30 from the descriptions and commits of PRs #87 to #99, `git log` of `dev`, the "Resolved by Lead" lines of `docs/spec.md` at each merge, the test files at each merge, `docs/decisions.md`, `CLAUDE.md`, the skills, the agent, the hooks, the earlier retros, and what the Lead reported from outside the repo. The session transcripts were not read: the guard blocked the extraction script of `retro` step 3, and the Lead chose to count from the PRs, the commits and their own numbers instead (marked "reported by the Lead" below).

## What was done

All PRs were squash-merged into `dev` (one parent each).

| PR | Title | Merge on `dev` |
|---|---|---|
| [#87](https://github.com/nguyettran-agilityio/lunch-app/pull/87) | Handle the M2-1 open points and plan for the dishes and build-your-own rules screens | 38b631e |
| [#88](https://github.com/nguyettran-agilityio/lunch-app/pull/88) | Implement M2-1 the dishes and build-your-own rules screens | 5890ca2 |
| [#90](https://github.com/nguyettran-agilityio/lunch-app/pull/90) | Handle the M2-2 open points and plan for the days and settings screens | ab5c44e |
| [#91](https://github.com/nguyettran-agilityio/lunch-app/pull/91) | Implement M2-2 the days and settings screens | 5f83637 |
| [#93](https://github.com/nguyettran-agilityio/lunch-app/pull/93) | Handle the M2-3 open points and plan for the buildings screen | ecb712b |
| [#94](https://github.com/nguyettran-agilityio/lunch-app/pull/94) | Implement M2-3 the buildings screen | c31cef8 |
| [#96](https://github.com/nguyettran-agilityio/lunch-app/pull/96) | Handle the M2-4 open points and plan for the customer's week, day menu and plate builder | b7bd43e |
| [#97](https://github.com/nguyettran-agilityio/lunch-app/pull/97) | Implement M2-4 the customer's week, day menu and plate builder | 5855f13 |
| [#99](https://github.com/nguyettran-agilityio/lunch-app/pull/99) | Handle the loading frame of every page and the dimmed Save of an unchanged form | 8a6186b |

The other numbers between #87 and #99 are issues. At the end of M2 the check runs 921 Vitest and 282 Playwright tests (813 and 206 at the end of M1).

## Went well

- **G23 worked.** From #91 on, the code PRs no longer stopped mid-way for ordinary choices: #94 (B77, B78), #97 (B80, B81) and #99 (B82) each list Claude's choices in a table for the Lead.
- **Docs PRs came before code PRs** for each of the four milestone PRs (G18), and #99 was its own PR with its own issue (#98).
- **Tests run on the old code first.** In #99 the new Playwright tests were run on the code before the fix and all five failed at the expected step.
- **Full check before every push**, all six commands, in every PR.
- **Preview trials as numbered steps** (G24) in every M2 plan; the Lead tried M2-2 on 27/11 and 30/11 step by step.

## Went wrong

### Claude

| Mistake | Times | Evidence |
|---|---|---|
| The questions to the Lead grew after each review round | 5 asks | "Resolved by Lead" lines at each merge: M2-1 12 (CN-80) then 14 more from the reviewer (CN-81); M2-2 14 then 21 (CN-83), 25 after #91; M2-3 6 then 11 (CN-84); M2-4 4 then 10 (CN-85), 11 after #97; CN-86 3 then 8 in #99. In CN-84 and CN-85 the Lead chose Claude's proposal on every point raised by the reviewer. The Lead reported M2-3 (6 → 11) and M2-4 (4 → 12) |
| Copied docs to the scratchpad and was blocked by the guard | 3 (reported by the Lead) | The docs of #93 (M2-3), the plan of M2-4, and this retro: step 3 of `retro` asks for a script in the scratchpad, and the guard blocked running it (G19). In this retro Claude stopped and asked after the block |
| A test count that did not change while tests were said to be added | 2 | #97: the S-C5 commit (`722fa26b`) rewrote the test "AC254 U3 … minimum 0" into "AC260 U9" instead of adding one, so Vitest stayed 921 (U3 is still covered by `__tests__/menu-screens.test.tsx` and `e2e/menu.spec.ts`). #99: one test of `__tests__/screens.test.tsx` was changed in place (Vitest 921; Playwright 277 → 282). Both counts were right; the reports did not say which tests were new and which were changed. Reported by the Lead |
| A number in a PR description not taken from the files | 1 | #96 says "CN-85 (12 answers" while CN-85 had 10 "Resolved by Lead" lines at its merge |
| A test failure written down instead of fixed (G15) | 1 | #91: a first `npm test` run had 2 tests of `accounts.test.ts` and `test-seed.test.ts` fail; they passed alone and in two full runs after, and the PR only says so. In this retro `npm test` was run 3 times on `dev` (8a6186b): see "Not checked" |

### User

- **The code-PR prompt was typed again 3 times** (M2-2, M2-3, M2-4; reported by the Lead): branch from `dev` after the plan PR is merged, code the plan, small choices by G23 with a table in the PR, stop only for the database outside the plan, Supabase's tables, money or secrets, full check and `spec-reviewer` until no defect, the PR with the table of new texts, preview not tried yet.

### Hook

- **Item 5 of the M1 retro is still not done.** The guard's block messages do not yet end with "Stop, tell the user the reason and wait; do not retry another way." Issue #12 is still open.
- **`retro` step 3 and the guard disagreed**: the skill asked for an extraction script in the scratchpad, and the guard blocks running a script file from outside the repo (G19). Fixed in the skill (G28); the guard is not loosened.

### Process

- **Many `spec-reviewer` rounds on code PRs**, within G22 ("until no defect is left"): #88 6 rounds, #91 3 plus 3 after the preview fixes, #94 5, #97 4 plus 2 after the Lead's S-C5 answer, #99 4. No proposal this time.

## Proposals

Rule used, as in the earlier retros: a mistake seen 2 times goes into `CLAUDE.md`; a rule broken 1 time gets a hook or an automatic check; a prompt retyped 2 times becomes a skill.

| # | Problem | Rule | Action | Where | Chosen |
|---|---|---|---|---|---|
| 1a | Questions grew after the review rounds | Skill | `start-milestone` writes the draft plan and the zero-questions test, runs `spec-reviewer` round 1 on it, then asks the Lead once with every point; the docs PR's second round reviews only what changed | `start-milestone`, `check-and-push`, G27 | Yes |
| 1b | Same | Change a settled decision | Extend G23 to docs and plan PRs: Claude picks a point the spec does not say | G23 | No |
| 2a | Docs copied to the scratchpad | `CLAUDE.md` | New line: read docs with Read or `git show dev:<file>`; only scratch files written with Write in the scratchpad | `CLAUDE.md`, G28 | Yes |
| 2b | `retro` step 3 against the guard | Skill | Read the transcripts with read-only `jq` or `grep`, no script file | `retro`, G28 | Yes |
| 2c | Same, on the hook side | Hook (the user edits it) | Let the guard run a scratchpad script that writes no file | `.claude/hooks/guard.mjs` | No |
| 3 | Test count reports | `CLAUDE.md` and skill | Step 8 of `check-and-push` gives the counts with the names of tests added, changed in place and removed; every number from a command on the final files; new `CLAUDE.md` line | `check-and-push`, `CLAUDE.md`, G29 | Yes |
| 4 | Code-PR prompt retyped | Skill | New `code-milestone` skill from the Lead's prompt | `.claude/skills/code-milestone/`, G30 | Yes |
| 5 | Item 5 of the M1 retro not done | Hook (the user edits it) | Reminder only, no change in this PR | this file | Yes |
| 6 | Test failure of #91 not fixed | G15 | Run `npm test` 3 times in this retro; if a test still fails, open an issue, not fixed in the retro PR | issue | Yes |

Not chosen: 1b (the Lead: what the spec does not say is business, still ask me, gathered once as in 1a) and 2c (the Lead: do not loosen the guard).

Added by the user after reviewing the proposals:

- The text of the code-PR prompt for item 4, recorded in G30.
- Item 6: run `npm test` 3 times right in the retro and report; if it still fails, open an issue and do not fix it in the retro PR.
- Count what the PRs and commits can show, and mark the rest "reported by the Lead"; the session transcripts are not read in this retro.

## Not checked

- The session transcripts of M2 were not read (see the top), so the hook blocks of #93 and of the M2-4 plan, what Claude did right after them, and the code-PR prompts of M2-2 and M2-3 come from the Lead.
- The changed `start-milestone`, `check-and-push` and `retro` and the new `code-milestone` were not run on a milestone; only `check-and-push` ran, for this PR.
- Item 6: `npm test` was run 3 times on `dev` (8a6186b, while only docs and skills were being edited): 21 files and 921 tests passed each time, so the failure of #91 did not come back and no issue was opened. Whether it is a rare flaky failure is not known.

## Open issues

| Issue | Topic |
|---|---|
| [#8](https://github.com/nguyettran-agilityio/lunch-app/issues/8) | Company email in commit history on a public repo (from phase 0) |
| [#10](https://github.com/nguyettran-agilityio/lunch-app/issues/10) | Check the Vercel production deployment on the first `dev` → `main` release (from phase 0) |
| [#11](https://github.com/nguyettran-agilityio/lunch-app/issues/11) | Regenerate `package-lock.json` so its root entry has `engines` (from phase 0) |
| [#12](https://github.com/nguyettran-agilityio/lunch-app/issues/12) | Guard hook parser misses commands hidden in variables or scripts; also blocks scratchpad paths with a variable (M1 retro); the stop message of item 5 of the M1 retro |
| [#18](https://github.com/nguyettran-agilityio/lunch-app/issues/18) | Shared meals, left for v2 (CN-36) |
