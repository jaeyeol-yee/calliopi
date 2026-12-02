# 빠른 시작

설치를 마쳤다면([설치와 검사](./install.md)) Pi를 열고 Calliopi가 더한 것을 하나씩 써 봅니다.

![Pi 대화 데모: 사용자 입력과 답변, 도구 호출](../../assets/scenarios/conversation.gif)

## 1. 대화 기록 헤더 보기

Pi를 열면 사용자 입력과 모델의 각 응답 앞에 헤더가 붙어 있습니다. 모양을 바꾸려면 `/cl-headers compact`(한 줄) 또는 `/cl-headers off`를 입력합니다. 자세한 내용은 [대화 기록 헤더](../guide/status.md#대화-기록-헤더와-thinking-테두리)에 있습니다.

## 2. 파일 하나 편집하기

`/cl-edit`를 입력하면 floating terminal에 fzf가 뜹니다. 파일을 고르면 Vim이 열리고, 저장하고 나오면 바뀐 내용이 다음 대화에 전달됩니다. → [파일 편집과 기록 탐색](../guide/edit-and-log.md)

## 3. 명령을 옆 pane에서 돌리기

tmux, herdr, Rex 안에서 Pi를 쓰고 있다면 `/cl-run npm test`로 명령을 옆 pane에서 돌립니다. Pi는 그동안 다른 일을 할 수 있고, 끝나면 결과가 다음 대화에 전달됩니다. → [옆 pane에서 명령 실행](../guide/run.md)

## 4. 일을 서브에이전트에 맡기기

모델에게 "리뷰어한테 이 변경을 맡겨"처럼 말하면 모델이 `subagent` 도구로 자식 Pi를 띄웁니다. `/cl-agents`로 자식의 화면을 볼 수 있습니다. → [서브에이전트에 일 맡기기](../guide/delegate.md)

## 5. 사용량과 로그인 상태 보기

`/cl-usage`는 구독 사용량을, `/cl-usage doctor`는 각 CLI의 설치·로그인 상태를 보여 줍니다. → [사용량과 상태 보기](../guide/status.md)

명령 전체는 [명령](../reference/commands.md), 모델이 쓰는 도구는 [모델 도구](../reference/tools.md)에 있습니다.
