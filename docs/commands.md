# 명령과 도구 목록

Calliopi가 Pi에 더하는 것을 한곳에 모았습니다. 자세한 사용법은 각 패키지 페이지에 있습니다.

## Pi 명령 (`/cl-…`)

Pi 입력창에서 직접 입력합니다.

| 명령 | 하는 일 | 패키지 |
|---|---|---|
| `/cl-agents` | 서브에이전트를 goal별 목록으로 보고, 각 에이전트의 Pi 화면을 floating window로 엽니다 | [calliopi-agents](../packages/calliopi-agents/README.md#cl-agents-목록과-화면) |
| `/cl-goal` | 세션에 goal 하나를 열고, 끝날 때까지 이어서 일하게 합니다 | [calliopi-agents](../packages/calliopi-agents/README.md#active-goal) |
| `/cl-note` | 세션에 대한 한 줄 메모를 남깁니다. 모델에게는 보내지 않습니다 | [calliopi-agents](../packages/calliopi-agents/README.md#cl-note-세션-메모) |
| `/cl-debrief` | smell과 함께 끝난 세션을 별도 모델이 백그라운드에서 읽게 합니다(기본은 꺼짐) | [calliopi-agents](../packages/calliopi-agents/README.md#cl-debrief-세션이-끝난-뒤의-분석) |
| `/cl-fanout` | Cursor Cloud Agents 팬아웃과 추적 | [calliopi-fanout](../packages/calliopi-fanout/README.md) |
| `/cl-edit` | fzf로 파일을 골라 Vim으로 편집하고, 변경분을 다음 대화에 전달합니다 | [calliopi-workflows](../packages/calliopi-workflows/README.md#cl-edit-파일-picker--vim) |
| `/cl-log` | 커밋 → 변경 파일 → diff를 floating terminal에서 탐색합니다 | [calliopi-workflows](../packages/calliopi-workflows/README.md#cl-log-git-기록-탐색) |
| `/cl-preview` | fzf로 찾은 파일을 옆 pane에 띄웁니다 | [calliopi-workflows](../packages/calliopi-workflows/README.md) |
| `/cl-run`, `/cl-jobs` | 명령을 옆 pane에서 실행하고, 상태와 출력을 봅니다 | [calliopi-workflows](../packages/calliopi-workflows/README.md#cl-run-cl-jobs-옆-pane에서-명령-실행) |
| `/cl-plugsmith` | 플러그인을 만들고 검사하고 설치합니다 | [plugsmith](../packages/plugsmith/README.md#명령) |
| `/cl-headers` | 대화 기록 헤더와 thinking 테두리 | [ui](../packages/ui/README.md#대화-기록-헤더와-thinking-테두리) |
| `/cl-branch` | 현재 브랜치의 PR을 footer에 표시합니다 | [ui](../packages/ui/README.md#브랜치-상태-cl-branch) |
| `/cl-usage` | 구독 사용량 gauge와 CLI 상태(`/cl-usage doctor`) | [ui](../packages/ui/README.md#구독-사용량과-cli-상태-cl-usage) |

## 모델이 쓰는 도구

모델이 대화 중에 스스로 호출합니다.

| 도구 | 하는 일 | 패키지 |
|---|---|---|
| `subagent` | 일을 자식 Pi에 맡기고 결과를 받습니다 | [calliopi-agents](../packages/calliopi-agents/README.md#위임-subagent-도구) |
| `goal_create`, `goal_get`, `goal_update` | 세션의 goal을 열고, 진행을 기록하고, 끝냅니다 | [calliopi-agents](../packages/calliopi-agents/README.md#active-goal) |
| `ask_user` | 선택지와 레이아웃 미리보기가 있는 질문을 사용자에게 합니다 | [calliopi-ask](../packages/calliopi-ask/README.md) |
| `calliopi_fanout_*` | Cursor Cloud Agents를 띄우고, 상태·보고·diff를 보고, 후속 지시를 보냅니다 | [calliopi-fanout](../packages/calliopi-fanout/README.md) |
| `web_fetch` | 웹 페이지를 텍스트로 읽습니다 | [core](../packages/core/README.md#기본-도구-web_fetch) |

## CLI

| 명령 | 하는 일 | 패키지 |
|---|---|---|
| `plugsmith` | 플러그인 개발 도구의 CLI판 | [plugsmith](../packages/plugsmith/README.md) |
| `calliopi-fanout` | 팬아웃 추적기의 독립 CLI | [calliopi-fanout](../packages/calliopi-fanout/README.md) |
| `npm run signals` | 세션 메모와 smell을 모아 보여 줍니다 | [calliopi-agents](../packages/calliopi-agents/README.md#세션-smell-npm-run-signals) |
