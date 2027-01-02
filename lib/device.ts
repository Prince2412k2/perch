import type { Settings } from './model';

const issuer = 'https://auth.openai.com';
// Public client ID used by the Codex device protocol (also used by OpenCode).
const client = 'app_EMoamEEZ73f0CkXaXp7hrann';
export const verification = `${issuer}/codex/device`;
export type Device = { id: string; code: string; interval: number };
export type CodexSettings = Extract<Settings, { provider: 'codex' }>;

function post(path: string, body: Record<string, string> | URLSearchParams, signal: AbortSignal) {
  const form = body instanceof URLSearchParams;
  return fetch(`${issuer}${path}`, {
    method: 'POST', redirect: 'error', credentials: 'omit', cache: 'no-store', signal,
    headers: { 'Content-Type': form ? 'application/x-www-form-urlencoded' : 'application/json' },
    body: form ? body : JSON.stringify(body),
  });
}

export async function startDevice(signal: AbortSignal): Promise<Device> {
  const response = await post('/api/accounts/deviceauth/usercode', { client_id: client }, signal);
  if (!response.ok) throw new Error(`Could not start Codex sign-in (${response.status}).`);
  const data = await response.json();
  if (typeof data.device_auth_id !== 'string' || typeof data.user_code !== 'string') {
    throw new Error('Invalid verification response.');
  }
  return { id: data.device_auth_id, code: data.user_code, interval: Math.max(5, Number(data.interval) || 5) * 1000 + 3000 };
}

async function token(params: Record<string, string>, model: string, signal: AbortSignal,
  previous?: CodexSettings): Promise<CodexSettings> {
  const response = await post('/oauth/token', new URLSearchParams({ ...params, client_id: client }), signal);
  if (!response.ok) throw new Error(`Codex authorization failed (${response.status}).`);
  const data = await response.json();
  const refresh = data.refresh_token ?? previous?.refresh;
  if (typeof data.access_token !== 'string' || typeof refresh !== 'string') throw new Error('Incomplete authorization.');
  let account = previous?.account;
  // The claim only selects the account header. The API verifies the bearer token.
  for (const jwt of [data.id_token, data.access_token]) {
    if (typeof jwt !== 'string') continue;
    try {
      const claims = JSON.parse(atob(jwt.split('.')[1]!.replace(/-/g, '+').replace(/_/g, '/')));
      const id = claims.chatgpt_account_id ?? claims['https://api.openai.com/auth']?.chatgpt_account_id ??
        claims.organizations?.[0]?.id;
      if (typeof id === 'string' && /^[\w-]+$/.test(id)) { account = id; break; }
    } catch { /* Tokens may be opaque. */ }
  }
  return { provider: 'codex', model, secret: data.access_token, refresh, account,
    expires: Date.now() + (Number(data.expires_in) || 3600) * 1000 };
}

export async function pollDevice(device: Device, model: string, signal: AbortSignal) {
  const response = await post('/api/accounts/deviceauth/token', {
    device_auth_id: device.id, user_code: device.code,
  }, signal);
  if (response.status === 403 || response.status === 404) return;
  if (!response.ok) throw new Error(`Device verification stopped (${response.status}).`);
  const { authorization_code, code_verifier } = await response.json();
  if (typeof authorization_code !== 'string' || typeof code_verifier !== 'string') throw new Error('Invalid device authorization.');
  return token({ grant_type: 'authorization_code', code: authorization_code, code_verifier,
    redirect_uri: `${issuer}/deviceauth/callback` }, model, signal);
}

export function refreshCodex(settings: CodexSettings, signal: AbortSignal) {
  return token({ grant_type: 'refresh_token', refresh_token: settings.refresh }, settings.model, signal, settings);
}
