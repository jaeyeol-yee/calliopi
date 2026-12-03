# Cursor Cloud로 팬아웃하기

서로 의존하지 않는 작업은 Cursor Cloud Agents에 나눠 맡길 수 있습니다. 예를 들어 설치 안내와 명령 레퍼런스를 각각 점검하게 한 뒤 결과를 한곳에서 확인할 수 있습니다.

Cursor 인증이 필요합니다. `CURSOR_API_KEY`를 설정하거나, 저장소 루트에서 `npm exec -- calliopi-fanout login`으로 로그인하세요. 클라우드 에이전트는 GitHub에 올라간 코드만 볼 수 있으므로 작업에 필요한 변경은 먼저 푸시하세요.

1. Pi에 `/cl-fanout 설치 안내와 명령 레퍼런스를 각각 점검해 줘`를 입력합니다.
2. 계획 표에서 작업 범위와 과금 안내를 확인합니다. 수정하려면 `Edit plan`, 실행하려면 `Launch N`을 선택합니다.
3. `/cl-fanout inbox`에서 작업을 고르고 Enter를 눌러 상세 결과를 봅니다. 배치가 끝나면 보고서가 다음 대화에 전달됩니다. 다시 보려면 `/cl-fanout report`를 입력하세요.

코드를 바꾸는 작업이라면 [PR 리뷰와 머지](../packages/calliopi-fanout.md#pr-리뷰와-머지)를 참고하세요. 여러 세션에서 작업을 볼 때 어떤 결과가 어디에 표시되는지는 [팬아웃의 상태와 레지스트리](../concepts/fanout.md)에서 설명합니다.
