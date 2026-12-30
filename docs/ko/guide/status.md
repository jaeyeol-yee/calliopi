# 사용량과 상태 보기

`/cl-usage`를 열면 구독 사용량이 표시됩니다. 특정 서비스만 보려면 `/cl-usage claude cursor`처럼 이름을 붙이세요. 로그인 문제를 확인할 때는 `/cl-usage doctor`로 상태 탭을 바로 엽니다.

| 키 | 동작 |
|---|---|
| `Tab` | 사용량과 상태 탭 전환 |
| `r` | 현재 탭 새로고침 |
| `Esc` | 닫기 |

“로그인 확인 안 됨”은 로그아웃을 뜻하지 않습니다. CLI가 설치돼 있어도 Calliopi가 응답 형식을 알아보지 못하면 이렇게 표시합니다. 표에 표시된 로그인 명령과 CLI 응답을 확인하세요. [지원 서비스와 인증 방식](../packages/ui.md#구독-사용량과-cli-상태-cl-usage)에서 세부 동작을 볼 수 있습니다.

## 현재 브랜치의 PR

`/cl-branch`는 현재 브랜치와 연결된 GitHub PR을 보여 줍니다. `gh`에 로그인해야 하며, `/cl-branch refresh`로 상태를 다시 조회할 수 있습니다. 화면 하단의 PR 표시를 숨기려면 `/cl-branch off`를 입력하세요.

## 대화 기록 헤더와 thinking 테두리

`/cl-headers compact`는 대화 헤더를 한 줄로 줄이고, `/cl-headers off`는 헤더를 숨깁니다. 모델의 사고 과정 테두리만 끄려면 `/cl-headers thinking off`를 입력하세요. 헤더 위쪽 선의 오른쪽 끝에는 메시지를 보낸 시각과 Pi 응답에 걸린 시간이 표시되며, `/cl-headers time off`로 숨길 수 있습니다. 표시만 바뀌고 저장된 대화와 모델에 보낸 내용은 그대로입니다.
