// LLM judge for `llm` and `baseline` graders, only when --judge-model is given: three votes through
// `pi -p --no-tools`, PASS on two of three, as Claude Code does. Pi runs whatever provider the model names.
import { spawnSync } from 'node:child_process';
import { detect, type Env } from '#lib/clients/detect.ts';
import type { Judge } from '#lib/eval/grade.ts';

export function piJudge(model: string, env: Env, extensions: string[] = []): Judge {
  const bin = detect('pi', env).bin;
  return async (criteria, subject, baseline) => {
    if (!bin) throw new Error('the judge runs through pi, which is not on PATH');
    const prompt = [
      'You grade the output of an AI agent. Answer with exactly one word: PASS or FAIL.',
      `Criteria:\n${criteria}`,
      baseline ? `Reference transcript (the output must satisfy the criteria at least as well):\n${baseline.slice(0, 20_000)}` : '',
      `Output to grade:\n${subject.slice(0, 40_000)}`,
    ].filter(Boolean).join('\n\n');
    let pass = 0;
    for (let i = 0; i < 3 && pass < 2 && i - pass < 2; i++) {
      const r = spawnSync(bin, ['-p', '--no-tools', '--no-session', '--no-extensions', '--no-skills', '--no-context-files', '--no-approve', '--no-mcp',
        ...extensions.flatMap((e) => ['-e', e]), '--model', model, prompt], { env: env as NodeJS.ProcessEnv, encoding: 'utf8', timeout: 180_000 });
      if (/\bPASS\b/.test(r.stdout) && !/\bFAIL\b/.test(r.stdout)) pass++;
    }
    return pass >= 2;
  };
}
