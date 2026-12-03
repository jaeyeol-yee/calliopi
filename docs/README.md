# docs: 문서 사이트

Calliopi 문서 사이트(VitePress)의 원본입니다. `main`에 push하면 <https://jaeyeol-yee.github.io/calliopi/>로 배포됩니다. 이 파일은 사이트에 싣지 않습니다.

```bash
npm run docs:dev         # 로컬 서버 (저장하면 바로 반영)
npm run docs:build       # 빌드 + 링크·앵커 검사
npm run docs:i18n:check  # 번역 쌍의 섹션 구조 검사
npm test -w @calliopi/docs
```

## 무엇이 어디에 있나

| 경로 | 내용 |
|---|---|
| `index.md`, `guide/` | 기본 언어인 영어 홈, 개요와 설치 |
| `ko/` | 한국어 전체 문서. 주소도 `/ko/`로 시작합니다 |
| `ko/reference/` | `commands.md`, `tools.md`, `api/`는 `scripts/gen-reference.ts`가 빌드 전에 생성합니다. `cli.md`, `config.md`는 직접 씁니다 |
| `ko/packages/*.md`, `ko/dev/*.md` | 패키지 README와 저장소 문서의 미러. 내용은 원본에서 고칩니다 |
| `cloud.md` | 저장소 스크립트가 참조하는 파일. 사이트 주소는 `/ko/dev/cloud`입니다 |
| `.vitepress/site-map.ts` | 사이트가 보여 주는 저장소 파일 목록과 링크 해석 규칙 |
| `.vitepress/config.mts` | 사이트 설정 |
| `scripts/check-links.ts` | 빌드 뒤 링크·앵커 검사 |
| `public/` | 파비콘, 공유 이미지(`og.png`). `public/scenarios`는 `assets/scenarios`(데모 GIF)로 가는 링크입니다 |

저장소 안에서만 쓰는 기록(모델 문구의 근거, 조사 메모)은 `notes/`에 두고 사이트에 싣지 않습니다.

## 쓰는 규칙

영어가 기본 언어입니다. 영어판이 없는 페이지로 연결할 때는 링크에 한국어 문서라는 점을 표시합니다. 언어 선택 메뉴는 각 언어의 홈으로 이동합니다. 배포 빌드는 이전 `/en/`과 한국어 문서 주소에 리디렉션을 만듭니다.

가이드는 독자가 할 일과 기대할 결과부터 설명합니다. 이유와 동작은 문단으로, 순서가 중요한 절차는 번호 목록으로, 옵션과 단축키는 표로 씁니다. README에서 그대로 가져오기 어려운 절차는 `docs/`에 직접 쓰고 세부 명세로 링크합니다.
- **링크는 상대 경로로, 그 파일 기준으로 씁니다.** GitHub에서 동작하는 링크를 쓰면 사이트에서도 동작합니다.
  - 사이트가 보여 주는 파일(예: `../core/README.md#구독-사용량`)로 가는 링크는 그 페이지로 바뀝니다.
  - 그 밖의 저장소 파일(스크립트, `notes/`)로 가는 링크는 GitHub의 그 파일로 바뀝니다. 이미지는 GitHub의 원본 파일(raw)을 가리킵니다.
  - 앵커는 GitHub가 만드는 형태 그대로 씁니다(소문자, 문장 부호 제거, 공백은 `-`). 한글은 그대로 둡니다.
- **새 README를 사이트에 실으려면** `site-map.ts`의 목록(`PACKAGE_MIRRORS`, `DEV_MIRRORS`)에 추가하고, `ko/packages/` 또는 `ko/dev/`에 `@include` 자리표시를 만듭니다.
- **깨진 링크는 빌드를 실패시킵니다.** 없는 페이지로 가는 링크와 없는 `#앵커`로 가는 링크가 모두 실패입니다. 제목을 바꾸면 그 앵커를 쓰는 링크도 함께 고칩니다.

## 번역 쌍 검사

[`i18n-pairs.json`](i18n-pairs.json)에 등록된 영어·한국어 문서만 검사합니다. 현재는 설치 문서 한 쌍입니다. 양쪽에 꼭 있어야 하는 섹션은 제목 바로 위에 같은 ID를 붙입니다. ID는 제목을 번역하거나 고쳐도 바꾸지 않습니다.

```md
<!-- i18n:verify-install -->
## 설치 확인
```

섹션을 추가하거나 삭제할 때는 양쪽 문서에 반영하세요. `npm run docs:i18n:check`와 문서 CI는 누락·중복 ID를 검사합니다. 설치처럼 읽는 순서가 중요하면 `ordered: true`로 등록해 순서도 검사합니다. 표시하지 않은 섹션과 번역 내용 자체는 검사하지 않습니다.

## 코드 예시

- 실행할 수 있는 TypeScript 예시는 ```` ```ts twoslash ````로 씁니다. 빌드할 때 패키지 소스(`.ts`)로 타입 검사를 받고, 틀리면 빌드가 실패합니다. 읽는 사람은 마우스를 올려 타입과 소스의 doc comment를 봅니다. 그래서 `packages/*/lib/`가 바뀌어도 `docs` workflow가 돌고, `main`에서는 다시 배포됩니다.
- 예시에 필요하지만 보여 줄 필요는 없는 선언은 `declare const run: RunProgram;`처럼 쓰고 `// ---cut---` 위에 둡니다.
- `// ^?`를 식 아래에 두면 그 타입이 예시 안에 표시됩니다.
- 모양만 설명하는 시그니처(예: 도구 인자 형태)는 검사하지 않는 ```` ```ts ````로 둡니다.

## 바꿀 때

기능을 바꾸는 PR은 그 기능의 README를 같은 PR에서 고칩니다. 명령·도구 설명은 등록 코드에서, API 요약은 doc comment에서 고칩니다.

## README 구간

가이드와 개념 페이지는 README의 일부를 가져옵니다.

```md
<!-- #region run -->
## /cl-run, /cl-jobs: 옆 pane에서 명령 실행
…
<!-- #endregion run -->
```

```md
<!--@include: ../../../packages/calliopi-workflows/README.md#run-->
```

- 구간 표시는 GitHub 화면에 보이지 않습니다. 구간 하나는 보통 `##` 섹션 하나입니다.
- 가져온 글의 링크와 이미지는 페이지 기준으로 다시 계산됩니다. README에서 쓰던 상대 링크를 그대로 씁니다. 같은 README 안의 `#앵커`는 그 README 페이지로 갑니다.
- 없는 구간을 가져오면 빌드가 실패합니다.

## 데모 GIF

`demo/scenarios/<name>.yaml`로 녹화한 `assets/scenarios/<name>.gif`는 문서에서 해당 파일 기준의 상대 경로로 넣습니다. 예를 들어 `ko/guide/`에서는 `../../../assets/scenarios/<name>.gif`를 씁니다. 사이트는 이 GIF를 직접 내려줍니다(`/scenarios/<name>.gif`).
