import { afterEach, expect, test, vi } from 'vitest';
import { pollDevice, startDevice } from './device';

afterEach(() => vi.unstubAllGlobals());

test('device authorization waits for approval and exchanges the approved code', async () => {
  const request = vi.fn()
    .mockResolvedValueOnce(Response.json({ device_auth_id: 'device', user_code: 'SHORT', interval: '5' }))
    .mockResolvedValueOnce(new Response(null, { status: 404 }))
    .mockResolvedValueOnce(Response.json({ authorization_code: 'grant', code_verifier: 'verifier' }))
    .mockResolvedValueOnce(Response.json({ access_token: 'access', refresh_token: 'refresh' }));
  vi.stubGlobal('fetch', request);
  const signal = new AbortController().signal;
  const device = await startDevice(signal);
  expect(device).toEqual({ id: 'device', code: 'SHORT', interval: 8000 });
  expect(await pollDevice(device, 'model', signal)).toBeUndefined();
  expect(await pollDevice(device, 'model', signal)).toMatchObject({ provider: 'codex', secret: 'access', refresh: 'refresh' });
  const [url, options] = request.mock.calls[3]!;
  expect(url).toBe('https://auth.openai.com/oauth/token');
  expect(options.body.get('code')).toBe('grant');
  expect(options.body.get('code_verifier')).toBe('verifier');
});
