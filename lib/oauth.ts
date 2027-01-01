import { brand } from './brand';
function encode(bytes: Uint8Array) {
  return btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

export function authorizationCode(value: string, redirect: string, state: string) {
  const url = new URL(value);
  const target = new URL(redirect);
  const code = url.searchParams.get('code');
  if (url.origin !== target.origin || url.pathname !== target.pathname ||
      url.searchParams.get('state') !== state || url.searchParams.has('error') || !code) {
    throw new Error('Invalid authorization response.');
  }
  return code;
}

export async function signIn() {
  const redirect = browser.identity.getRedirectURL();
  const verifier = encode(crypto.getRandomValues(new Uint8Array(32)));
  const state = encode(crypto.getRandomValues(new Uint8Array(24)));
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier));
  const params = new URLSearchParams({
    callback_url: redirect, state, code_challenge: encode(new Uint8Array(digest)),
    code_challenge_method: 'S256', key_label: brand,
  });
  const callback = await browser.identity.launchWebAuthFlow({
    url: `https://openrouter.ai/auth?${params}`, interactive: true,
  });
  const code = authorizationCode(callback ?? '', redirect, state);
  const result = await fetch('https://openrouter.ai/api/v1/auth/keys', {
    method: 'POST', credentials: 'omit', redirect: 'error', cache: 'no-store',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ code, code_verifier: verifier, code_challenge_method: 'S256' }),
  });
  if (!result.ok) throw new Error('Authorization failed.');
  const { key } = await result.json();
  if (typeof key !== 'string' || !key) throw new Error('Missing key.');
  return key;
}
