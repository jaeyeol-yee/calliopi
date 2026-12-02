# @calliopi/calliopi-ask

`ask_user`: Pi를 돌리는 모델이 어떤 모델이든, 선택지가 있는 질문을 사용자에게 하고 답을 JSON으로 받습니다. 모델이 정하는 것은 "무엇을 물을지"뿐이고, 검증, 화면, preview, 입력, 응답 형식, 사람이 없을 때의 처리는 모두 이 패키지가 정해진 대로 합니다. 어느 모델의 내장 질문 도구(`AskUserQuestion`, `request_user_input`)도 흉내 내지 않습니다.

<!-- #region request -->
## 요청

```ts
ask_user({ questions: Array<{          // 1~4개
  id: string, title: string,           // title: 탭 이름, 12자 이하
  prompt: string,
  choice: 'one' | 'many',
  allowText?: boolean,                 // 직접 입력, 기본 true
  options: Array<{ id: string, label: string, detail?: string, preview?: string }>  // 2~6개
}> })
```

`preview`는 **레이아웃 XML**입니다. 모델은 구조와 글자만 적고, 테두리와 너비는 터미널이 맞춥니다.

| 요소 | 속성 | 내용 |
|---|---|---|
| `<row>`, `<col>` | `flex`(1~3), `gap`(0~2), `title`, `border` | 다른 요소 (가로 / 세로) |
| `<text>` | `style`(title, muted, accent, strong), `align` | 글 |
| `<list>` | `ordered`, `align` | `<item>` 1~10개 |
| `<table>` | | `<tr>` 안에 `<th>`/`<td>` (열 5, 행 8 이하) |
| `<field>` | `label` | 값 |
| `<button>`, `<input>`, `<placeholder>` | `align`(button, placeholder), `height`(placeholder 1~8) | 라벨 |
| `<divider/>`, `<spacer size="1"/>` | | |

요소, 따옴표 속성, 글, 기본 엔티티 다섯 개만 받습니다(DTD, 다른 엔티티, 처리 명령 없음). 깊이 6, 요소 60개, 글 2,000자 이하. 가장 바깥이 `row`/`col`이 아니면 `col`로 감싼 것으로 봅니다.
<!-- #endregion request -->

<!-- #region response -->
## 응답

```json
{ "status": "answered", "answers": { "<questionId>": { "options": ["<optionId>"], "text": "...", "comment": "..." } } }
{ "status": "cancelled" }
{ "status": "unavailable", "reason": "..." }
{ "status": "invalid", "errors": [ { "at": "questions[0].options[1].preview line 3:14", "message": "..." } ] }
```

`text`는 고르는 대신 직접 적은 답, `comment`는 답에 붙인 의견입니다(화면에서 `c`). 개수와 길이 제한은 도구 schema가 아니라 이 패키지가 검사합니다. 그래서 Pi의 schema 검증 문구가 아니라 언제나 이 JSON이 돌아갑니다.
<!-- #endregion response -->

<!-- #region screen -->
## 화면

- 질문이 여러 개면 탭과 Submit 탭(답 요약, 모두 답해야 제출). `many`는 Space로 고르고, 직접 입력은 `one` 질문의 선택을 대신합니다.
- `c`: 지금 질문의 답에 의견을 붙입니다. 고른 답은 그대로 두고, 질문에 머뭅니다(비우면 삭제). 목록 아래와 Submit 요약에 `💬`로 보입니다.
- preview: 100칸 이상이면 선택지 옆, 좁으면 아래. 선택지를 옮겨도 화면 높이가 그대로입니다. `ctrl+o`는 고른 preview만 화면 너비로 크게(위아래 스크롤).
- 레이아웃 그리기는 결정적입니다: `row`는 `flex`로 너비를 나누고 남는 칸은 큰 `flex`부터, 자식이 가장 긴 단어보다 좁아지거나(20칸까지) 8칸 미만이 되면 그 `row`만 세로로 쌓습니다. 한글 같은 넓은 글자는 2칸. 모델이 넣은 터미널 escape와 제어 문자는 지웁니다.

| 실행 | 동작 |
|---|---|
| TUI | 위 화면 |
| RPC | 질문마다 select (preview 없음), 직접 입력은 input, `many`는 선택지마다 confirm |
| `pi -p`, json | `unavailable`: 답할 사람이 없음 |
| Calliopi 서브에이전트 자식 | `unavailable`: 자식 화면은 아무도 보지 않으므로 `finish` 보고에 질문을 넣으라고 안내 |
<!-- #endregion screen -->

<!-- #region xml-rationale -->
## preview 형식을 XML로 정한 근거

`bench/`: 4개 모델(claude-sonnet-5-5, claude-opus-5-5, gpt-6.1-terra, gpt-6.2-sol) × XML/평평한 JSON 노드 × 레이아웃 과제 10개 × 3회 = 240회(2026-11-28, $1.85, 기록은 `pr-assets`의 `bench-records/2026-11-28-ask-preview.tgz`).

- 두 형식 모두 오류를 돌려받은 뒤 100% 통과했고, 통과한 preview는 모두 의도한 구조와 글을 담았습니다.
- XML은 첫 시도 통과율이 GPT 계열에서 6~7%p 높고(Claude는 같음), 요청 길이가 절반(중앙값 612자 대 1,048자), 비용이 약 31% 적었습니다.
- 첫 시도 실패 20건은 모두 문법이 지나치게 엄격했던 탓(바깥에 `<table>` 하나, `placeholder`의 `align`)이라 문법을 고쳤고, 기록된 첫 요청 240개를 다시 채점하면 모두 통과합니다.
- 고친 문법, schema(개수·길이 제한을 코드로), 의견(`comment`) 설명까지 넣은 최종 도구로 다시 240회(2026-11-29, $1.90): 네 모델, 두 형식 모두 첫 시도 통과·구조·글 100%. 기록은 `bench-records/2026-11-29-ask-preview-rerun.tgz`.

재귀 JSON schema는 쓰지 않습니다: provider마다 `$ref`, `oneOf` 지원이 다르고, Pi는 이런 schema를 strict 모드로 보내지 않습니다. XML은 도구 schema에서 문자열 하나일 뿐입니다.
<!-- #endregion xml-rationale -->

## 확인

- `npm test`: 파서, 검증, 렌더러(너비별 snapshot, 모든 줄이 정확히 그 너비), 화면 상태, `pi -p`·서브에이전트·잘못된 요청 경로
- `npm run smoke`: 실제 Pi TUI를 가상 터미널로 띄우고 스크립트 모델이 `ask_user`를 부르게 해, 키 입력부터 모델이 받은 답까지 확인(120칸: 미리보기, ctrl+o, 의견, 여러 개 선택, 제출 / 70칸: 직접 입력, 취소). 모델 호출 없음
- 데모: `demo/scenarios/ask-user.yaml` (`npm run demo -- ask-user`)
- `npm run bench -- --models … --runs 3`: 모델별 preview 작성 정확도(유료)
