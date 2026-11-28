# Benchmark run records

Run records of `bench/` (Calliopi), not part of any release. Each archive holds one directory per spec:
`runs.jsonl` and `runs/<arm>/<class>__<name>/rep<N>/{answer.txt,stderr.txt,work/}`; session files and
subagent records are left out, and the home directory in stack traces reads `~`.

| archive | specs | runs |
|---|---|---|
| `2026-11-27.tgz` | s0-calib, s0-hard, s1-coarse, s2-effort (partial), pr-delegation | 536 |
| `2026-11-28.tgz` | everything so far: the above, plus s0-access, s0-cache, pr-delegation-partial-1 (stopped by a usage limit), s3-hard, s3-bounds-v3, s2-drop, s2-drop-openai; and the derived s3-final (s3-hard re-graded with review/bounds v3) and s2-drop-all (s2-drop's Anthropic arms with s2-drop-openai) | 2,524 records, of which 869 are derived (1,655 runs) |
| `2026-11-28-claude.tgz` | the Claude runs at ten per task and effort: s2-drop-2026-11-28a and s2-drop (Anthropic arms, two runs each), s2-sonnet-k10, s2-sonnet-k10-rest, s2-opus-k10; and the derived s2-claude-k10 (all of them re-graded with small-fix/event-order v4, repetitions renumbered 1–10) | 1,705 runs, 1,600 derived |
| `2026-11-28-ask-preview.tgz` | calliopi-ask preview formats: XML vs flat JSON nodes, claude-sonnet-5-5, claude-opus-5-5, gpt-6.1-terra, gpt-6.2-sol, 10 layout tasks × 3 runs (`askbench-full/records.jsonl`, `summary.md`), and the 8-run pilot | 248 |
| `2026-11-29-ask-preview-rerun.tgz` | the same 240 runs after the grammar fixes (any outermost element, align on list/button/placeholder), counts and lengths moved out of the schema, and comments in the result (`askbench-full2/`) | 240 |
| `2026-11-29-ask-trace.tgz` | ask_user in a real Pi TUI session, one run each for claude-sonnet-5-5 and gpt-6.1-terra (`report.json`, `screens.txt`, the session file and what the model built; `packages/calliopi-ask/scripts/trace.ts`) | 2 |

Re-grade with the current oracle, no model called:

    git show origin/pr-assets:bench-records/2026-11-28.tgz > /tmp/records.tgz
    node bench/rescore.ts /tmp/records.tgz --out /tmp/rescore.md

A report of one spec: extract the archive and run `npm run bench -- --report <dir>/<spec>`.

calliopi-ask preview records are graded by `packages/calliopi-ask/bench/run.ts` (`grade`); each record keeps the
ask_user call arguments, so the current grammar can re-check them without a model.
