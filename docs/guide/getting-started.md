# Install Calliopi

<!-- i18n:requirements -->
## Requirements

Calliopi runs on macOS and Linux. [Install Pi and sign in](https://github.com/earendil-works/pi/blob/main/packages/coding-agent/docs/quickstart.md) first. Use Node.js 22.18 or later on the 22 line, or 23.6 or later on the 23 line.

<!-- i18n:install -->
## Install

```sh
git clone https://github.com/jaeyeol-yee/calliopi ~/agent-labs/calliopi
cd ~/agent-labs/calliopi
npm install
pi install "$PWD"
```

Pi loads Calliopi from this directory. Start a new Pi session or type `/reload` in a running session.

<!-- i18n:verify-install -->
## Verify the installation

Type `/cl-` in Pi: if `/cl-usage` and `/cl-edit` appear in the suggestions, the extensions are loaded.

See the [quickstart](../ko/start/quickstart.md) or [command reference](../ko/reference/commands.md) for what to try next. Both are in Korean.
