// Everything that talks to Spotify: sign in (PKCE, no secret needed), token refresh, API calls.
const SCOPES = 'user-read-playback-state user-modify-playback-state user-library-read playlist-read-private playlist-read-collaborative';
const store = chrome.storage.local;
export const redirectUri = chrome.identity.getRedirectURL();

export class SpotifyError extends Error {
  constructor(status, message, reason) { super(message); this.status = status; this.reason = reason; }
}

const b64url = (buf) => btoa(String.fromCharCode(...new Uint8Array(buf))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const random = () => b64url(crypto.getRandomValues(new Uint8Array(48)));

async function tokenRequest(params) {
  const res = await fetch('https://accounts.spotify.com/api/token', { method: 'POST', body: new URLSearchParams(params) });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new SpotifyError(res.status, data.error_description || 'Spotify sign in failed', data.error);
  const { auth = {} } = await store.get('auth');
  const next = {
    clientId: params.client_id,
    access: data.access_token,
    refresh: data.refresh_token || auth.refresh,
    expires: Date.now() + (data.expires_in - 60) * 1000,
  };
  await store.set({ auth: next });
  return next;
}

export async function signIn(clientId) {
  const verifier = random();
  const state = random();
  const challenge = b64url(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier)));
  const url = 'https://accounts.spotify.com/authorize?' + new URLSearchParams({
    client_id: clientId, response_type: 'code', redirect_uri: redirectUri, scope: SCOPES,
    code_challenge_method: 'S256', code_challenge: challenge, state,
  });
  const back = await chrome.identity.launchWebAuthFlow({ url, interactive: true });
  const q = new URL(back).searchParams;
  if (q.get('state') !== state) throw new Error('The sign in response did not match. Try again.');
  if (!q.get('code')) throw new Error('Spotify access was not granted.');
  await tokenRequest({ client_id: clientId, grant_type: 'authorization_code', code: q.get('code'), redirect_uri: redirectUri, code_verifier: verifier });
}

export const isSignedIn = async () => Boolean((await store.get('auth')).auth?.refresh);
export const signOut = () => store.remove('auth');

let refreshing = null; // one refresh at a time, because Spotify swaps the refresh token
async function token(force) {
  const { auth } = await store.get('auth');
  if (!auth) throw new SpotifyError(401, 'Not signed in', 'signed_out');
  if (!force && Date.now() < auth.expires) return auth.access;
  refreshing ??= tokenRequest({ client_id: auth.clientId, grant_type: 'refresh_token', refresh_token: auth.refresh })
    .catch(async (e) => {
      if (e.reason === 'invalid_grant') { await signOut(); throw new SpotifyError(401, 'Spotify signed you out', 'signed_out'); }
      throw e;
    })
    .finally(() => { refreshing = null; });
  return (await refreshing).access;
}

let waitUntil = 0;
export async function api(method, path, body, retried) {
  if (Date.now() < waitUntil) throw new SpotifyError(429, 'Spotify asked Platter to slow down. Try again shortly.');
  const res = await fetch('https://api.spotify.com/v1' + path, {
    method,
    headers: { Authorization: 'Bearer ' + (await token(retried)), ...(body && { 'Content-Type': 'application/json' }) },
    body: body && JSON.stringify(body),
  });
  if (res.status === 401 && !retried) return api(method, path, body, true);
  if (res.status === 429) waitUntil = Date.now() + (Number(res.headers.get('Retry-After')) || 5) * 1000;
  const text = await res.text();
  let data = null;
  try { data = text ? JSON.parse(text) : null; } catch { /* some player commands answer with plain text */ }
  if (!res.ok) throw new SpotifyError(res.status, data?.error?.message || `Spotify error ${res.status}`, data?.error?.reason);
  return data;
}
