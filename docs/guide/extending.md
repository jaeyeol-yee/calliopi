# 확장에서 쓰기

Pi 확장에서 `@calliopi/core`로 사용량을 조회하거나 파일 선택 절차를 만들 수 있습니다. 화면 부품은 [`@calliopi/ui`](../reference/api/ui.md)에서 가져옵니다.

## CLI 로그인 상태 확인

`@calliopi/core/usage`의 `checkClis`는 provider CLI마다 설치 여부, 버전, 로그인 상태를 돌려줍니다. 각 CLI의 상태 명령으로 확인하고, 로그인된 응답의 모양이 맞을 때만 `ok`로 봅니다.

```ts twoslash
import { PROVIDER_IDS, checkClis, defaultEnv } from '@calliopi/core/usage';

const statuses = await checkClis(PROVIDER_IDS, defaultEnv());
for (const s of statuses) {
  if (s.auth === 'ok') console.log(`${s.label}: ${s.detail ?? '로그인됨'}`);
  else if (s.auth === 'unconfirmed') console.log(`${s.label}: 확인 안 됨 → ${s.login}`);
  //                                                                      ^?
}
```

`auth`는 `'ok' | 'unconfirmed' | 'missing' | 'timeout'` 중 하나입니다. 자세한 판정 기준은 [core 패키지의 CLI 로그인 상태](../packages/core.md#cli-로그인-상태)에 있습니다. 공개된 함수와 타입 전체는 [API: @calliopi/core](../reference/api/core.md)에 있습니다.

## 구독 사용량 읽기

`fetchUsage`는 provider마다 사용량을 한꺼번에 읽습니다. 한 provider가 실패해도 나머지는 그대로 나오고, 실패한 provider는 `error`에 이유를 담습니다.

```ts twoslash
import { fetchUsage, type UsageSnapshot } from '@calliopi/core/usage';

const snapshots: UsageSnapshot[] = await fetchUsage(['claude', 'codex']);
for (const { label, metrics, error } of snapshots) {
  if (error) { console.log(`${label}: ${error}`); continue; }
  for (const m of metrics) console.log(label, m.label, m.unit === 'percent' ? `${m.used}%` : m.used);
}
```

## fzf 워크플로우 만들기

`@calliopi/core/workflow`의 `runWorkflow`는 fzf 단계를 쌓아 가며 실행합니다. 항목을 고르면 다음 단계로 가거나(`next`), 그 자리에 머물거나(`'stay'`), 값으로 끝납니다(`done`). 프로그램을 실행하는 함수(`run`)는 주입받으므로, Pi의 floating terminal에서도 테스트용 가짜에서도 같은 로직을 실행할 수 있습니다.

```ts twoslash
import type { RunProgram } from '@calliopi/core/types';
import { runWorkflow, type WorkflowStep } from '@calliopi/core/workflow';

declare const run: RunProgram; // e.g. TerminalOverlay.run from @calliopi/ui/terminal-overlay
declare const files: string[];
// ---cut---
const pick: WorkflowStep<string> = {
  name: 'files',
  prompt: 'File > ',
  items: files,
  async onSelect({ index }, io) {
    await io.run('vim', ['--', files[index]!]);
    return { done: files[index]! };
  },
};
const picked = await runWorkflow(pick, { run, directory: '/tmp/my-flow' });
//    ^?
```

실제 사용 예는 `calliopi-workflows`의 `/cl-edit`(파일 → Vim)와 `/cl-log`(커밋 → 파일 → pager)입니다. 단계 동작의 자세한 규칙은 [core 패키지의 워크플로우](../packages/core.md#워크플로우)에 있습니다. Pi에 명령이나 도구를 등록하는 방법은 [Pi 문서의 Extensions](https://github.com/earendil-works/pi/blob/main/packages/coding-agent/docs/extensions.md)에 있습니다.
