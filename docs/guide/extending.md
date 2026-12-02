# 확장에서 쓰기

Calliopi의 아래 계층 패키지(`core`, `ui`)는 Pi 확장에서 가져다 쓸 수 있습니다. 이 페이지의 코드 예시는 사이트를 빌드할 때 패키지 소스(`.ts`)를 기준으로 타입 검사를 받습니다. API가 바뀌어 예시가 맞지 않게 되면 빌드가 실패합니다. 코드 위에 마우스를 올리면 타입이 보입니다.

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

`@calliopi/core/workflow`의 `runWorkflow`는 fzf 단계를 쌓아 가며 실행합니다. 항목을 고르면 다음 단계로 가거나(`next`), 그 자리에 머물거나(`'stay'`), 값으로 끝납니다(`done`). 프로그램을 실행하는 함수(`run`)는 주입받으므로, Pi의 floating terminal에서도 테스트용 가짜에서도 같은 코드가 돕니다.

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

실제 사용 예는 `calliopi-workflows`의 `/cl-edit`(파일 → Vim)와 `/cl-log`(커밋 → 파일 → pager)입니다. 단계 동작의 자세한 규칙은 [core 패키지의 워크플로우](../packages/core.md#워크플로우)에 있습니다. 확장 자체를 만드는 방법(\`registerCommand\`, \`registerTool\`)은 [Pi 문서의 Extensions](https://github.com/earendil-works/pi/blob/main/packages/coding-agent/docs/extensions.md)에 있습니다.
