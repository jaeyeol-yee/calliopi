# 설치와 확인

<!-- i18n:requirements -->
## 요구 사항

Calliopi는 macOS와 Linux에서 동작합니다. [Pi를 설치하고 로그인](https://github.com/earendil-works/pi/blob/main/packages/coding-agent/docs/quickstart.md)한 뒤 Node.js 버전을 확인하세요. Node 22는 22.18 이상, Node 23은 23.6 이상이 필요합니다. Calliopi는 최신 Pi 계열을 지원합니다.

빠른 시작의 파일 편집을 따라 하려면 `rg`, `fzf`(0.37 이상), `vim`이 필요합니다. Git 기록 탐색에는 `git`과 `less`도 필요합니다. 자세한 최소 버전과 네이티브 빌드 요구 사항은 [저장소 README](../../../README.md#요구-사항)를 참고하세요.

<!-- i18n:install -->
## 설치

```sh
git clone https://github.com/jaeyeol-yee/calliopi ~/agent-labs/calliopi
cd ~/agent-labs/calliopi
npm install
pi install "$PWD"
```

Pi는 이 디렉터리를 직접 읽습니다. 설치 후 새 Pi를 열거나, 이미 열린 Pi에서 `/reload`를 입력하세요.

<!-- i18n:verify-install -->
## 확인

Pi 입력창에 `/cl-`를 입력했을 때 `/cl-usage`나 `/cl-edit`가 명령 후보에 보이면 확장이 로드된 것입니다. 이제 [빠른 시작](./quickstart.md)에서 파일 하나를 편집해 보세요. 저장소 코드를 수정하거나 테스트하려면 [기여 안내](../dev/contributing.md)를 참고하세요.
