# What is Calliopi?

Calliopi is a modular local harness for [Pi](https://github.com/earendil-works/pi). It ships Pi extensions, tools, commands and themes in separate packages; registering the root package with Pi loads them all.

::: info Korean first
The manuals for each package are in Korean. This English section covers the overview and setup; the package pages it links to are Korean.
:::

## The name

**Calliopi** comes from the **music of a carousel**. The calliope, an instrument some steam carousels played, gave the name; its ending became **pi** after Pi, the runtime it builds on. On a carousel each horse moves on its own yet all turn within one frame; Calliopi aims to be the music alongside, giving Pi's features one flow and one feel.

## Packages

| Package | Layer | What it does |
|---|---|---|
| [`calliopi-agents`](/packages/calliopi-agents) | app | Subagents (`subagent` tool, `/cl-agents`), goals (`/cl-goal`), session notes and smells |
| [`calliopi-ask`](/packages/calliopi-ask) | app | `ask_user`: questions with choices and layout previews |
| [`calliopi-fanout`](/packages/calliopi-fanout) | app | Cursor Cloud Agents fan-out and tracking (`/cl-fanout`) |
| [`calliopi-workflows`](/packages/calliopi-workflows) | app | Floating terminal workflows (`/cl-edit`, `/cl-log`, `/cl-preview`, `/cl-run`, `/cl-jobs`) |
| [`plugsmith`](/packages/plugsmith) | app | Plugin tooling (`plugsmith` CLI, `/cl-plugsmith`) |
| [`ui`](/packages/ui) | ui | Floating terminal, tables, transcript headers, branch status, usage (`/cl-usage`) |
| `context` | context | Context composition, skills, prompt templates (a skeleton for now) |
| [`core`](/packages/core) | core | Execution primitives (fzf selection, workflows, runners, PR lookup, usage) and the `web_fetch` tool |

A package uses only layers below its own: `app` uses `ui` and `core`, `ui` uses `core`, and `core` uses no other package.
