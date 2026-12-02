# 설정 파일과 환경 변수

## 설정 파일

Pi agent 디렉터리(기본 `~/.pi/agent`, Pi의 [Settings](https://github.com/earendil-works/pi/blob/main/packages/coding-agent/docs/settings.md) 참고) 안에 둡니다. 파일이 없으면 기본값을 씁니다.

| 파일 | 내용 | 쓰는 곳 |
|---|---|---|
| `calliopi-ui.json` | `usage.providers`(`/cl-usage`에 보일 provider), `branchStatus`(footer의 PR 상태) 등 화면 설정 | [ui](../packages/ui.md) |
| `calliopi-agents.json` | `debrief`(켜기, 모델, 시간 제한), 서브에이전트 기록 정리 설정 | [calliopi-agents](../packages/calliopi-agents.md) |
| `calliopi-web.json` | `web_fetch`가 읽어도 되는 호스트 규칙 | [core의 web_fetch](../packages/core.md#기본-도구-web_fetch) |
| `calliopi-notes.jsonl` | `/cl-note`가 남기는 메모(한 줄에 하나, 권한 0600). 설정이 아니라 기록입니다 | [세션 신호](../concepts/session-signals.md) |

## 환경 변수

| 변수 | 뜻 | 기본값 |
|---|---|---|
| `CALLIOPI_MULTIPLEXER` | 쓸 터미널 멀티플렉서를 지정합니다(`rex`, `herdr`, `tmux`). 지금 그 안에 있지 않으면 없는 것으로 봅니다 | 자동 감지 |
| `CALLIOPI_PREVIEW_PLAIN` | `1`이면 `/cl-preview`가 bat·delta 없이 색 없는 텍스트로 보여 줍니다 | — |
| `CALLIOPI_CONFIG_DIR` | 팬아웃 Automation 설정을 둘 디렉터리 | `~/.config/calliopi` |
| `CALLIOPI_NODE` | 팬아웃 추적기를 실행할 Node | `node` |
| `CURSOR_API_KEY` | Cursor API 키. 없으면 `~/.cursor/sdk/auth.json`의 로그인을 씁니다 | — |
| `CURSOR_SDK_AUTH_FILE` | Cursor SDK 로그인 파일 경로 | `~/.cursor/sdk/auth.json` |
| `CURSOR_FANOUT_DIR` | 팬아웃 상태(레지스트리) 디렉터리 | `./.cursor-fanout` |
| `CURSOR_FANOUT_RPM` | 분당 요청 상한 | `15` |
| `CURSOR_FANOUT_MAX` | 한 번에 띄울 에이전트 상한 | `20` |
| `CURSOR_FANOUT_TICK_MS` | 폴링 주기(ms) | `5000` |
| `CURSOR_FANOUT_DEBUG` | 켜면 디버그 로그를 남깁니다 | — |
| `CURSOR_API_BASE`, `CURSOR_ENDPOINT` | Cursor API 주소(테스트·mock 서버용) | `https://api.cursor.com`, `https://api2.cursor.sh` |

`CALLIOPI_AGENT_DIR`는 부모 Pi가 자식 Pi에 넘기는 내부 변수입니다. 직접 설정하지 않습니다.
