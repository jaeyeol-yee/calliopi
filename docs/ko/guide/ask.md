# 사용자에게 묻기

모델은 결정이 사용자 몫일 때 `ask_user` 도구로 선택지를 붙여 묻습니다. 선택지에는 화면 레이아웃 미리보기를 붙일 수 있고, 사용자는 Pi 화면에서 고르거나 직접 입력합니다. 사용자가 할 일은 고르는 것뿐이라 따로 켤 설정은 없습니다.

![ask_user 데모: 선택지와 레이아웃 preview, 탭과 Submit](../../../assets/scenarios/ask-user.gif)

<!--@include: ../../../packages/calliopi-ask/README.md#screen-->

요청과 응답의 형식은 [모델 도구의 ask_user](../reference/tools.md#ask_user)에, preview를 XML로 정한 이유는 [ask_user의 레이아웃 preview](../concepts/ask-preview.md)에 있습니다.
