# CLI

Pi 밖, 터미널에서 쓰는 명령입니다. Pi 안의 명령은 [명령](./commands.md)에 있습니다.

| 명령 | 하는 일 | 자세히 |
|---|---|---|
| `plugsmith <command>` | 플러그인 하나를 만들고(`create`, `add`), 검사하고(`lint`, `doctor`, `eval`), 설치·동기화·묶음(`install`, `uninstall`, `sync`, `pack`)합니다. Pi 안의 `/cl-plugsmith`과 같은 명령입니다 | [plugsmith](../packages/plugsmith.md#명령) |
| `calliopi-fanout <command>` | Cursor Cloud 팬아웃 추적기의 독립 CLI입니다. 상태 디렉터리는 `--dir`, `$CURSOR_FANOUT_DIR`, `./.cursor-fanout` 순으로 정합니다 | [calliopi-fanout](../packages/calliopi-fanout.md) |

## 저장소 스크립트

저장소 루트에서 `npm run <이름>`으로 실행합니다.

| 스크립트 | 하는 일 |
|---|---|
| `check` | import 규칙, 버전, 타입, 테스트, demo·bench 테스트를 차례로 돌리고 첫 실패에서 멈춥니다 |
| `check:imports`, `check:version`, `typecheck`, `test` | `check`의 각 단계 |
| `version:bump`, `version:sync` | 하네스 릴리스 번호 올리기, 설치된 Pi 버전 따라가기([기여 안내의 버전](../dev/contributing.md#버전)) |
| `signals` | 세션 메모와 smell을 세션 결과별·하네스 버전별로 모아 봅니다([세션 신호](../concepts/session-signals.md)) |
| `demo`, `demo:check`, `demo:test` | 데모 GIF 녹화와 검사([데모 GIF](../dev/demo.md)) |
| `bench`, `bench:test` | 모델 벤치마크([벤치마크](../dev/bench.md)) |
| `docs:dev`, `docs:build`, `docs:preview` | 문서 사이트 |
