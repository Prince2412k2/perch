import { expect, test } from 'vitest';
import { diagnostic, parseDiagnostic } from './diagnostics';

test('logs correlation and timing without copying arbitrary fields', () => {
  const fields = {
    task: '143ff5ab', tool: 'act', ms: 123.75, http: 429,
    prompt: 'Private text', url: 'https://site.test/?token=private', secret: 'api-secret',
  };
  expect(diagnostic('tool.finished', fields)).toEqual({
    at: expect.any(String), event: 'tool.finished', task: '143ff5ab', tool: 'act', ms: 124, http: 429,
  });
  expect(diagnostic('tool.finished', { tool: fields.url, task: fields.secret, ms: Infinity })).toEqual({
    at: expect.any(String), event: 'tool.finished',
  });
  expect(parseDiagnostic({ event: fields.prompt })).toBeUndefined();
  expect(parseDiagnostic({ event: 'tool.finished', ...fields })).toMatchObject({
    event: 'tool.finished', tool: 'act', task: '143ff5ab',
  });
});
