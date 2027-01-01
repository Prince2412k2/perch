import { expect, test, vi } from 'vitest';
import { feelingFor, moodOf, question } from './feelings';

const reply = (choice: string, confidence?: number) => ({ answers: { feeling: { type: 'choice', choice, confidence } } });
test('the decision model chooses a face, and doubt leaves it alone', () => {
  expect(moodOf(reply('pleased', 0.9), false)).toBe('happy');
  expect(moodOf(reply('embarrassed'), true)).toBe('oops');
  expect(moodOf(reply('calm', 1), false)).toBeUndefined();
  expect(moodOf(reply('pleased', 0.3), false)).toBeUndefined();
  for (const odd of [undefined, {}, { answers: { feeling: { type: 'refusal' } } }, reply('constructor', 1)]) expect(moodOf(odd, false)).toBeUndefined();
});
test('it is only asked with an OpenRouter account of the user, and only about the words', async () => {
  const fetched = vi.fn(async (_url: string, _init: RequestInit) => new Response(JSON.stringify(reply('amused', 0.8))));
  vi.stubGlobal('fetch', fetched);
  expect(await feelingFor({ provider: 'codex', secret: 'x', model: 'm' }, 'hi')).toBeUndefined();
  expect(await feelingFor({ provider: 'openrouter', secret: '', model: 'm', baseUrl: 'https://owner.test' }, 'hi')).toBeUndefined();
  expect(fetched).not.toHaveBeenCalled();
  expect(await feelingFor({ provider: 'openrouter', secret: 'x', model: 'm' }, 'haha')).toBe('wink');
  expect(JSON.parse(fetched.mock.calls[0]![1].body as string)).toEqual(question('haha'));
  fetched.mockRejectedValueOnce(new Error('offline'));
  expect(await feelingFor({ provider: 'openrouter', secret: 'x', model: 'm' }, 'haha')).toBeUndefined();
  vi.unstubAllGlobals();
});
