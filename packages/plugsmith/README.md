# @calliopi/plugsmith

플러그인 **배포자**를 위한 개발 도구입니다. 플러그인 하나를 Pi, Claude Code, Codex, Cursor 네 클라이언트에 맞게 만들고, 검사하고, 개발본을 설치해 써 보고, 배포 전 점검하고, 평가합니다. CLI `plugsmith <명령>`과 Pi 명령 `/cl-plugsmith <명령>`은 같은 코드를 씁니다.

매니저가 아닙니다. 설치자용 보안 감사, 레지스트리, 게시는 하지 않습니다.

<!-- #region commands -->
## 명령

| 명령 | 하는 일 | 바꾸는 것 |
|---|---|---|
| `clients` | 각 클라이언트 CLI가 PATH에 있는지 | 없음 |
| `create <이름> [--client …] [--with …]` | 새 플러그인. Agent Plugins `plugin.json`(항상), `.claude-plugin/plugin.json`, `.cursor-plugin/plugin.json`, Pi `package.json`, README, CHANGELOG, 첫 스킬 | 새 디렉터리 |
| `add <종류> <이름>` | `skill`, `mcp`, `pi-extension`, `claude-hook`, `claude-command`, `claude-agent`, `cursor-rule` | 플러그인 파일 |
| `lint [경로] [--strict] [--verbose]` | 코어, Agent Skills, 클라이언트별, 교차, 중복 검사. `claude`가 있으면 `claude plugin validate` 결과도 합칩니다 | 없음 |
| `status [경로]` | 클라이언트마다 이 플러그인의 설치 사본, 범위, 켜짐 여부, 버전, 개발본 여부, 충돌 | 없음 |
| `doctor [경로] [--client …] [--strict]` | 클라이언트마다(Grok Bot 포함) 이 플러그인을 쓸 수 있는지: 읽는 매니페스트, 스키마 위반, 읽는 구성 요소와 무시하는 구성 요소. 알려진 스키마로만 판단하고 클라이언트가 설치돼 있는지는 보지 않습니다 | 없음 |
| `install [경로] [--local]` | 개발본을 설치하면서 **같은 플러그인의 기존 설치를 의도적으로 덮어씁니다** | 설정(백업, 기록) |
| `uninstall [경로]` | `install` 기록대로 원래 상태를 복원 | 설정 |
| `reload [경로]` | lint 후, 복사하는 클라이언트는 다시 복사하고 Pi 안이면 `/reload` | 복사본 |
| `sync [경로] [--client …]` | 모든 매니페스트의 이름, 버전, 설명, 메타데이터를 `plugin.json`에 맞춤. `--client`를 주면 그 클라이언트에 없는 매니페스트(예: Pi `package.json`)를 먼저 만듦 | 매니페스트 |
| `pack [경로]` | 배포 전 점검: lint 오류, `npm pack`에서 빠지는 선언 파일, CHANGELOG 항목, git 상태와 태그. 게시는 하지 않음 | 없음 |
| `eval [경로]` | Claude Code 평가 형식(`evals/`)을 각 클라이언트에서 실행 | `evals/results/` |

공통 옵션: `--client pi,claude,codex,cursor`(기본: 플러그인에 매니페스트가 있는 클라이언트. `doctor`는 `grokbot`도 받고 기본이 다섯 전부), `--local`(프로젝트 범위, 기본은 개인 설정), `--json`, `--yes`(확인 생략), `--dry-run`(계획만).
<!-- #endregion commands -->

<!-- #region principles -->
## 원칙

- **클라이언트 CLI가 있으면 그것으로 합니다.** 클라이언트가 관리하는 상태 파일(`installed_plugins.json`, `known_marketplaces.json`, `config.toml`)은 직접 쓰지 않습니다. `codex`가 버전 관리자 뒤에 숨어 있으면 `PLUGSMITH_CODEX_BIN`으로 경로를 줍니다(`PLUGSMITH_<CLIENT>_BIN`).
- **설정을 바꾸는 명령은 계획을 먼저 보여 주고 확인을 받습니다.** 바꾼 것은 `~/.pi/agent/plugsmith/`에 백업과 기록(journal)으로 남습니다.
<!-- #endregion principles -->

<!-- #region install -->
## `install`이 클라이언트마다 하는 일

| 클라이언트 | 덮어쓰는 방식 | `uninstall` |
|---|---|---|
| Pi | `settings.json`의 같은 패키지 항목을 개발본 경로로 교체(리소스 필터 유지), 없으면 추가 | 파일을 바이트 단위로 복원. 그 사이 사용자가 바꿨으면 건드리지 않고 알림 |
| Claude Code | 플러그인 디렉터리 자체를 마켓플레이스로 등록(`.claude-plugin/marketplace.json`, source `"./"`; 없으면 작성). 같은 범위의 설치본을 `uninstall --keep-data`, `이름@마켓플레이스` 설치 — 원본을 그대로 로드. 심볼릭 링크 없음 | 개발본 제거, 마켓플레이스 등록 해제, 작성한 파일 삭제, 대체했던 플러그인 재설치 |
| Codex | 같은 방식으로 `.agents/plugins/marketplace.json`(path `"./"`)과 `codex plugin remove/add`. Codex는 캐시에 복사하므로 `reload`가 다시 추가 | 같음 |
| Cursor | `~/.cursor/plugins/local/<이름>/`에 **복사**(그 밖을 가리키는 심볼릭 링크는 Cursor가 무시). 마켓플레이스 설치본은 CLI로 끌 수 없어 계획에 UI에서 끄라고 적습니다 | 복사본 제거, 이전 복사본 복원 |

플러그인이나 마켓플레이스 이름을 바꾼 뒤, 또는 체크아웃 폴더를 옮긴 뒤에는 `install`을 다시 실행하면 됩니다. 기록에 남은 예전 설치(이 체크아웃의 옛 이름이나 옛 마켓플레이스, 또는 사라진 경로에서 설치한 같은 이름의 플러그인)를 먼저 되돌리고, 그다음 계획을 세워 설치합니다. 예전 설치가 plugsmith가 쓴 플러그인 안 파일(예: 마켓플레이스 파일)을 그 뒤 사용자가 고쳤다면 고친 내용을 그대로 둡니다. 다른 경로에 아직 있는 체크아웃의 설치는 건드리지 않습니다. `status`는 이런 예전 설치를 알려 줍니다.

같은 플러그인의 두 사본이 함께 켜지면: Pi는 도구 이름이 겹칠 때 시작하지 못하고(직접 확인), Claude는 hooks를 한쪽만 등록하며, Cursor는 둘 다 로드합니다. `status`가 이를 보여 줍니다.
<!-- #endregion install -->

<!-- #region doctor -->
## `doctor`: 클라이언트마다 쓸 수 있는지

결과는 클라이언트마다 `ok`(그대로 읽음), `maybe`(문제없이 읽지만 대체 매니페스트로 읽음), `issues`(읽지만 경고·오류가 있거나 무시하는 구성 요소가 있음), `no`(읽지 못함) 넷 중 하나입니다. `maybe`는 Cursor와 Grok Bot이 `.cursor-plugin/plugin.json` 없이 `plugin.json`이나 `.claude-plugin/plugin.json`을 읽을 때입니다. 다른 형식의 매니페스트를 어떻게 다루는지는 자기 형식보다 덜 확실하기 때문입니다. 대체 매니페스트에 문제도 있으면 `issues`입니다. `no`는 클라이언트가 읽는 매니페스트가 없거나, 그 매니페스트가 깨졌거나 스키마·이름 규칙을 어길 때입니다(Codex가 거부하는 1.1.0 `plugin.json` 포함). 로드는 되는 오류(예: Pi host 패키지를 `dependencies`에 둠)는 `issues`입니다. `no`가 하나라도 있으면 종료 코드 1, `--strict`면 `ok`가 아닌 모든 결과(`maybe`, `issues`)가 1입니다. 클라이언트 CLI나 앱을 찾거나 실행하지 않습니다.

| 클라이언트 | 읽는 매니페스트 | 읽는 구성 요소 |
|---|---|---|
| Pi | `package.json`(없으면 관례 폴더로 로드) | skills, extensions, prompts, themes |
| Claude Code | `.claude-plugin/plugin.json`(없으면 폴더 이름으로 로드) | skills, commands, agents, hooks, MCP |
| Codex | `plugin.json`(Agent Plugins 1.0.0), 없으면 `.codex-plugin/plugin.json` | skills, MCP, hooks |
| Cursor | `.cursor-plugin/plugin.json`, 없으면 `plugin.json` | Cursor 형식: skills, rules, agents, commands, hooks, MCP. `plugin.json`만 있으면 skills와 MCP만 |
| Grok Bot | `.cursor-plugin/plugin.json` → `.claude-plugin/plugin.json` → `plugin.json` 중 처음 있는 것. 그 파일이 깨져도 다음으로 넘어가지 않음 | 검사하지 않음(매니페스트만) |

Grok Bot은 Cursor와 같은 회사(Anysphere)가 만든 데스크톱 앱이고, 플러그인은 팀에 zip으로 올립니다. plugsmith는 설치할 수 없어 `doctor`에서만 다룹니다(`install --client grokbot`은 거부). 공개된 스키마가 없어서 Grok Bot 1.3.0 앱 번들(`plugin-zip-archive.cjs`)의 매니페스트 파서를 `schemas/grokbot/plugin.schema.json`으로 옮겼습니다. Cursor 매니페스트 필드에 더해 `displayName`, `publisher`, `capabilities`(`canvas`), `minClientVersions`(`cursor`, `sand`, `sandMobile`; semver 또는 `"never"`)가 있고, 모르는 필드는 받아들입니다. `doctor`는 여기에 더해 다음을 봅니다.

- `minClientVersions.sand`가 `"never"`면 경고(앱은 이 필드를 파싱만 하고, 쓰는 곳은 번들에 없음), 버전이면 필요한 버전을 알림
- `$schema`가 Agent Plugins 1.0.0 id가 아니면 경고(Grok Bot은 읽되 표시함)
- `displayName`이 없으면 이름이 그대로 보인다고 알림
- 다른 매니페스트가 있지만 읽히지 않으면 알림
<!-- #endregion doctor -->

<!-- #region lint-layers -->
## lint 규칙 계층

- **core**: Agent Plugins `plugin.json`, `mcp.json`, `hooks.json`을 포함된 스키마(1.0.0, 1.1.0, Apache-2.0)로 검사. 알 수 없는 최상위 필드는 경고, 나머지 스키마 위반은 오류. 이름 규칙, 고정 위치의 종류, 플러그인 밖으로 나가는 경로와 심볼릭 링크.
- **skills**: Agent Skills frontmatter, 이름과 디렉터리 일치, description 길이, 없는 파일이나 밖을 가리키는 링크.
- **pi / claude / codex / cursor**: 각 클라이언트 매니페스트와 구성 요소 형식. 예: Pi host 패키지를 `dependencies`에 둠, Claude가 예약한 이름, Codex가 거부하는 1.1.0 `plugin.json`(Codex CLI 0.167.1에서 확인), Cursor가 확장하지 않는 `${PLUGIN_ROOT}`.
- **cross / dup**: 매니페스트 간 이름·버전·설명 불일치, Claude 버전 고정, 마켓플레이스 항목 이름과 매니페스트 이름 불일치, 중복 스킬·명령·MCP 서버.

`create`가 만든 플러그인은 모든 `--with` 조합에서 lint 오류와 경고가 없고 `claude plugin validate`를 통과합니다.
<!-- #endregion lint-layers -->

<!-- #region eval -->
## `eval`: Claude Code 평가 형식 호환

같은 `evals/`(`prompt.md`, `case.yaml`, `graders/*.md`, `mocks/`)를 네 클라이언트에서 돌립니다.

- **claude**: `claude plugin eval`에 그대로 넘깁니다.
- **pi**: 임시 agent 디렉터리(인증과 모델만 연결)에서 `pi -p --mode json`, 플러그인 켬(`-e`)과 끔 두 조건.
- **codex**: 임시 `CODEX_HOME`에서 `codex exec --json`, 그 안의 로컬 마켓플레이스로 플러그인 설치.
- **cursor**: `cursor-agent -p`. Cursor는 실제 `~/.cursor`에서 플러그인을 읽으므로 `install`로 넣어 둔 사본으로 플러그인 켬 조건만 돌립니다.

채점은 Claude 방식 그대로입니다: `regex`(contains, not_contains, count:N; last_message, trace, files, file, mock_calls), `tool_used`, `tool_order`, `file_exists`, 가중치, 두 조건 실행에서 `Skill`과 mock 호출 grader 제외, 실행 점수(통과 가중 비율), 케이스 점수(평균), Δ, `--threshold`. 각 클라이언트의 도구 호출은 Claude 도구 이름과 입력 키로 바꾸고, `skills/<이름>/SKILL.md`를 읽으면 `Skill` 호출로 셉니다. `llm`/`baseline` grader는 `--judge-model`을 줄 때만(pi로 세 번 투표). MCP mock은 같은 mock 파일을 읽는 stdio 서버가 응답합니다(`fixed`, 치환, `expect` 위반 시 중단). `history_file`과 `add_dirs`는 Claude 밖에서 지원하지 않는다고 보고합니다. sandbox가 없는 클라이언트(Pi, Cursor)에 Bash를 허용하면 확인을 받습니다. 결과는 `evals/results/<시각>/<클라이언트>.json`에 Claude 결과 형식으로 씁니다.
<!-- #endregion eval -->

## 테스트

`npm test`는 모델 비용 없이 돕니다(eval은 스크립트 모델 `test/faux.ts`). `PLUGSMITH_IT=1`이면 실제 `claude`, `codex` CLI로 임시 홈에서 install/uninstall 왕복도 돌립니다.

`PLUGSMITH_IT_MODELS=1`이면 실제 모델로(유료) `test/fixtures/codename`의 평가 케이스를 `claude plugin eval`과 `plugsmith eval --client pi,codex`로 돌려 점수가 같은지 봅니다. 스킬이 정한 코드명(`ZEPHYR-5`)은 모델이 추측할 수 없어서, 모든 클라이언트가 WITH 1, W/OUT 0이어야 합니다. 2026-11-28 실행: Claude(sonnet) $0.047, Pi(claude-sonnet-5-5) $0.009, Codex(구독, 비용 미보고) 모두 1/0, Δ +1. Cursor(플러그인 켬 조건만)도 1.0.

모델 이름은 클라이언트마다 다르므로 `--claude-model sonnet --pi-model anthropic/claude-sonnet-5-5`처럼 클라이언트별로 줍니다. `ANTHROPIC_API_KEY`가 설정돼 있으면 `claude`는 로그인보다 그 키를 먼저 씁니다. Cursor는 `CURSOR_API_KEY`가 없으면 Cursor SDK 로그인(`~/.cursor/sdk/auth.json`)의 키를 씁니다.
