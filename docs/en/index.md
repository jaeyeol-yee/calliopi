---
layout: home

hero:
  name: Calliopi
  text: A modular local harness on top of Pi
  tagline: Like the music beside a carousel, it gives Pi's many features one flow and one feel.
  actions:
    - theme: brand
      text: Get started
      link: /en/guide/getting-started
    - theme: alt
      text: What is Calliopi?
      link: /en/guide/what-is
    - theme: alt
      text: GitHub
      link: https://github.com/jaeyeol-yee/calliopi

features:
  - title: Subagents
    details: Each task a model hands off runs in a child Pi under a contract (task, done condition, budget) and reports back. /cl-agents shows each child's screen.
  - title: Cursor Cloud fan-out
    details: Send independent tasks to Cursor Cloud Agents and track their status and pull requests in the background.
  - title: Floating terminal workflows
    details: /cl-edit picks a file with fzf and opens it in Vim; /cl-log walks commits and diffs; /cl-run runs a command in a side pane.
  - title: Asking the user
    details: The ask_user tool asks questions with choices and layout previews, answered in Pi's screen.
  - title: Usage and CLI status
    details: /cl-usage shows Claude, Codex, Cursor and Antigravity usage as gauges, and each CLI's install and login state.
  - title: Plugin tooling
    details: plugsmith creates, lints and installs one plugin for Pi, Claude Code, Codex and Cursor.
---
