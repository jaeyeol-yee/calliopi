# Calliopi란

Calliopi는 [Pi](https://github.com/earendil-works/pi) 위에 얹는 모듈형 로컬 하네스입니다. Pi 확장, 도구, 명령, 테마를 패키지별로 나눠 제공하고, 루트 패키지 하나를 Pi에 등록하면 모두 함께 불러옵니다.

## 이름의 유래

**Calliopi**는 **회전목마에 흐르는 음악**에서 출발한 이름입니다. 일부 증기식 회전목마에서도 사용된 악기 [calliope](https://en.wikipedia.org/wiki/Calliope_(instrument))의 끝을 **pi**로 바꾸어, 기반 런타임인 Pi와 연결했습니다.

회전목마에서는 말들이 각자의 움직임을 가지면서도 하나의 틀 안에서 함께 돕니다. Calliopi는 그 곁에서 흐르는 음악처럼, Pi 위의 여러 기능에 일관된 흐름과 사용 경험을 더하는 하네스를 지향합니다.

브랜드에는 회전목마의 이미지를 남기되, 내부 패키지는 `core`, `context`, `ui`처럼 역할이 드러나는 이름을 씁니다. Pi에서 직접 입력하는 명령에는 짧은 `/cl-` 접두사를 붙입니다.

## 패키지

| 패키지 | 계층 | 하는 일 |
|---|---|---|
| [`calliopi-agents`](../../packages/calliopi-agents/README.md) | app | 서브에이전트(`subagent` 도구, `/cl-agents`), goal(`/cl-goal`), 세션 메모와 smell 집계 |
| [`calliopi-ask`](../../packages/calliopi-ask/README.md) | app | `ask_user`: 선택지와 레이아웃 미리보기가 있는 질문 |
| [`calliopi-fanout`](../../packages/calliopi-fanout/README.md) | app | Cursor Cloud Agents 팬아웃과 추적(`/cl-fanout`) |
| [`calliopi-workflows`](../../packages/calliopi-workflows/README.md) | app | floating terminal 워크플로우(`/cl-edit`, `/cl-log`, `/cl-preview`, `/cl-run`, `/cl-jobs`) |
| [`plugsmith`](../../packages/plugsmith/README.md) | app | 플러그인 개발 도구(`plugsmith` CLI, `/cl-plugsmith`) |
| [`ui`](../../packages/ui/README.md) | ui | floating terminal, 표, 대화 기록 헤더(`/cl-headers`), 브랜치 상태(`/cl-branch`), 사용량(`/cl-usage`) |
| `context` | context | 컨텍스트 구성, skill, prompt 템플릿(아직 스켈레톤) |
| [`core`](../../packages/core/README.md) | core | 실행 기본 요소(fzf 선택, 워크플로우, 실행기, PR 조회, 사용량)와 기본 도구 `web_fetch` |

패키지는 자기보다 낮은 계층만 가져다 씁니다. `app`은 `ui`와 `core`를, `ui`는 `core`를 씁니다. `core`는 다른 패키지를 쓰지 않습니다.

## 더 읽을 것

- 패키지가 어떻게 연결되고 어떤 규칙으로 서로를 가져다 쓰는지: [패키지 구조](../concepts/architecture.md)
- Pi가 맡는 부분과 Calliopi가 더하는 부분: [Pi와의 관계](../concepts/pi.md)
