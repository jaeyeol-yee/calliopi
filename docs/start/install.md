# 시작하기

## 요구 사항

| 항목 | 최소 | 비고 |
|---|---|---|
| OS | macOS, Linux | floating terminal(PTY)은 Windows를 지원하지 않습니다 |
| Node.js | 22.18.0 (23 계열은 23.6.0) | `.ts`를 빌드 없이 실행합니다 |
| Pi | 1.7.0에서 검증 | 최신 Pi 계열 하나만 지원합니다 |
| `node-pty` | prebuilt 또는 C/C++ 빌드 도구 | 네이티브 의존성입니다 |

`/cl-edit`, `/cl-log`에는 fzf(0.37.0 이상), ripgrep, Vim, git, less가 필요합니다. 도구별 최소 버전과 근거는 [루트 README의 요구 사항](../../README.md#요구-사항)에 있습니다.

## 설치

저장소를 받고 의존성을 설치한 뒤, 로컬 경로로 Pi에 한 번 등록합니다.

```bash
git clone https://github.com/jaeyeol-yee/calliopi ~/agent-labs/calliopi
cd ~/agent-labs/calliopi
npm install
pi install ~/agent-labs/calliopi
```

이미 실행 중인 Pi에서는 설치한 뒤 `/reload`를 입력합니다. Pi 입력창에서 설치하려면 `!pi install ~/agent-labs/calliopi`를 쓸 수 있습니다.

## 수정 반영

로컬 패키지는 복사되지 않고 원본 경로를 직접 참조합니다. 파일을 고친 뒤 Pi에서 `/reload`하면 현재 세션에 다시 불러옵니다.

- 저장 즉시 반영되는 HMR은 아닙니다. `/reload`는 확장 런타임을 다시 구성하고, 메모리 상태 보존을 보장하지 않습니다.
- 리소스 경로를 추가하거나 바꾸면 루트 manifest도 고친 뒤 `/reload`합니다.
- 별도 빌드 단계는 없습니다.

## 검사

루트에서 모든 패키지를 한 번에 검사합니다.

```bash
npm run check
```

import 규칙, 버전, 타입, 테스트를 차례로 돌리고 첫 실패에서 멈춥니다. 한 패키지만 돌리려면 `npm test -w @calliopi/ui`처럼 `-w`를 붙입니다.
