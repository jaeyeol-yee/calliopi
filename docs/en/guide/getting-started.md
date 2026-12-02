# Getting started

## Requirements

| Item | Minimum | Note |
|---|---|---|
| OS | macOS, Linux | The floating terminal (PTY) does not support Windows |
| Node.js | 22.18.0 (23.6.0 on the 23 line) | Runs `.ts` directly, without a build step |
| Pi | verified on 1.7.0 | Only the latest Pi line is supported |
| `node-pty` | a prebuilt binary, or C/C++ build tools | A native dependency |

`/cl-edit` and `/cl-log` need fzf (0.37.0 or later), ripgrep, Vim, git and less. The minimum version of each tool and why is in the [root README](../../../README.md#요구-사항) (Korean).

## Install

Clone the repository, install its dependencies, and register the local path with Pi once.

```bash
git clone https://github.com/jaeyeol-yee/calliopi ~/agent-labs/calliopi
cd ~/agent-labs/calliopi
npm install
pi install ~/agent-labs/calliopi
```

In a Pi that is already running, type `/reload` after installing.

## Changing the code

Pi reads the local package in place, without copying it. After editing a file, `/reload` in Pi loads it again into the current session. There is no build step.

## Checks

```bash
npm run check
```

Runs the import rules, version checks, type checks and tests in turn, stopping at the first failure.
