import { expect, it } from 'vitest';
import { modelFor, modelName } from './model';

it('a ChatGPT account gets model names without the OpenRouter prefix', async () => {
  for (const model of ['openai/gpt-6.2-sol', 'gpt-6.2-sol', ' OpenAI/GPT-6.2-Sol ']) expect((await modelFor({ provider: 'codex', secret: 'x', model })).id).toBe('gpt-6.2-sol');
  // Models newer than this build still go through.
  expect((await modelFor({ provider: 'codex', secret: 'x', model: 'openai/gpt-99' })).id).toBe('gpt-99');
  expect(modelName('openrouter', 'openai/gpt-6.2-sol')).toBe('openai/gpt-6.2-sol');
});
