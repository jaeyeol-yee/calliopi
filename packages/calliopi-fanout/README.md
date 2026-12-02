# @calliopi/calliopi-fanout

독립적인 작업을 Cursor Cloud Agents에 나눠 맡기고, 결과와 PR을 한곳에서 확인합니다. Pi에서는 `/cl-fanout`, 터미널에서는 `calliopi-fanout`을 사용합니다.

## 인증

트래커는 `CURSOR_API_KEY`를 먼저 읽고, 없으면 `~/.cursor/sdk/auth.json`을 읽습니다. 키가 없으면 `calliopi-fanout login`으로 브라우저 로그인을 시작하세요. `calliopi-fanout whoami`는 에이전트를 생성하지 않고 인증을 확인합니다.

## Pi에서 작업 보내기

작업 대상은 GitHub에 올라간 코드입니다. 로컬 변경이나 미추적 파일은 클라우드에서 볼 수 없고 Calliopi가 자동으로 푸시하지도 않습니다.

1. `/cl-fanout <목표>`를 입력합니다. 모델이 목표를 독립 작업으로 나눕니다.
2. 계획 표에서 저장소, 작업 수, 과금 안내를 확인합니다. `Edit plan`으로 수정하거나 `Launch N`으로 승인합니다. 승인하기 전에는 에이전트가 생성되지 않습니다.
3. `/cl-fanout inbox`에서 진행 중인 작업을 고르고 Enter로 자세히 봅니다. 완료 보고서는 다음 대화에 붙으며, `/cl-fanout report`로 다시 가져올 수 있습니다.

계획 파일을 직접 넘기려면 `/cl-fanout launch <spec.json>`을 사용합니다. 이 경우에도 승인 표가 열립니다.

## 현황과 보관

여러 Pi 세션에서 같은 작업을 볼 때는 `/cl-fanout attach`로 보고서를 받을 세션을 지정합니다. 다른 세션에는 간단한 현황과 완료 알림만 표시됩니다. `/cl-fanout detach`로 담당을 해제해도 클라우드 작업은 계속 실행됩니다.

완료 결과를 확인했다면 현황에서 `a`를 눌러 로컬에 보관합니다. 보관한 항목은 24시간 뒤 기본 목록에서 숨지만, `/cl-fanout history`에서 다시 볼 수 있습니다. 미검토 PR은 보관해도 검토 목록에 남습니다. 원격 에이전트도 보관하려면 `/cl-fanout archive <label>`을 실행하고 확인하세요. 보관은 취소나 삭제가 아닙니다.

## PR 리뷰와 머지

Cursor 작업이 끝나는 것과 GitHub에서 PR이 병합되는 것은 별개입니다. 현황에서 `d`로 변경 내용을 보고, `u`로 PR 상태를 다시 확인할 수 있습니다. PR 조회·수정 요청·병합에는 로그인한 `gh`가 필요합니다.

| 명령 | 동작 |
|---|---|
| `/cl-fanout pr <label>` | PR의 체크, 리뷰, 충돌 여부를 확인합니다. |
| `/cl-fanout fix <label> <요청>` | PR에 `@cursor` 댓글을 남깁니다. 저장소에 Cursor GitHub 연동이 필요합니다. |
| `/cl-fanout merge <label>` | 확인 후 표시된 커밋을 스쿼시 병합합니다. 새 커밋이 올라왔거나 병합을 막는 조건이 있으면 중단합니다. |

## 독립 CLI

저장소 루트에서 `npm exec -- calliopi-fanout --help`로 전체 명령과 옵션을 볼 수 있습니다. 실행 파일이 `PATH`에 있다면 `calliopi-fanout`을 바로 호출할 수 있습니다. 상태 디렉터리는 `--dir`, `CURSOR_FANOUT_DIR`, `./.cursor-fanout` 순으로 선택합니다.

```sh
calliopi-fanout launch --spec spec.json
calliopi-fanout launch --spec spec.json --yes
calliopi-fanout watch --exit-when-done
calliopi-fanout report
```

첫 명령은 계획만 출력합니다. 과금이 발생할 수 있는 작업 생성은 `--yes`를 붙였을 때만 시작됩니다. 이미 존재하는 에이전트는 `add`로 추적할 수 있습니다.

### spec 형식

`summary`는 작업 제목, `instruction`은 범위와 검증 방법, `output`은 받을 결과를 적는 필드입니다.

```json
{
  "title": "문서 점검",
  "defaults": { "repo": "https://github.com/OWNER/REPO", "ref": "main", "model": { "id": "auto" } },
  "agents": [
    {
      "label": "install-docs",
      "summary": "설치 안내를 점검한다",
      "instruction": "README의 설치 절차를 확인한다. 파일은 수정하지 않는다.",
      "output": "빠진 단계와 해당 줄 번호"
    }
  ]
}
```

## Automation

일반 실행은 Cursor REST API를 사용합니다. 웹훅 설정이 있으면 CLI는 기본적으로 Automation을 사용하며, 저장소와 모델은 해당 Automation 설정을 따릅니다. 실행 방식을 고정하려면 `launch --via rest` 또는 `launch --via automation`을 지정하세요.

Automation은 응답을 잃은 요청을 자동으로 다시 보내지 않습니다. 중복 생성을 피하기 위해 상태를 `post_ambiguous`로 남깁니다. 이 경로에서 Cursor가 사용량을 0으로 반환할 수 있으므로 보고서의 토큰 합계를 실제 비용으로 보지 마세요.

## 레지스트리

상태 디렉터리의 `registry.json`은 배치와 에이전트 ID, 실행 상태, 결과, PR을 기록합니다. 같은 계획 항목은 키로 식별하고, 한 에이전트의 후속 실행은 별도 run으로 기록합니다. `status`와 `report`는 이 파일을 읽으며, 트래커가 Cursor 상태를 갱신합니다. GitHub의 PR 상태는 별도로 조회합니다.
