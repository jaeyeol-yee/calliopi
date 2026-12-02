# 플러그인 만들고 설치하기

Plugsmith는 한 플러그인을 여러 클라이언트에 맞게 만들고 검사합니다. 다음은 Pi용 개발본을 만드는 예입니다. 저장소 루트에서 `npm exec --`로 CLI를 실행합니다.

```sh
npm exec -- plugsmith create my-plugin --client pi
npm exec -- plugsmith lint my-plugin
npm exec -- plugsmith install my-plugin --client pi
```

설치 계획을 확인하고 승인한 뒤, 열린 Pi에서 `/reload`를 입력하세요. `npm exec -- plugsmith status my-plugin`으로 설치 사본과 범위를 확인할 수 있습니다.

같은 플러그인이 이미 설치돼 있다면 개발본으로 바뀝니다. 이전 상태로 돌아가려면 `npm exec -- plugsmith uninstall my-plugin`을 실행하세요. 다른 클라이언트와 옵션은 [Plugsmith 명령표](../packages/plugsmith.md#명령)에 있습니다.
