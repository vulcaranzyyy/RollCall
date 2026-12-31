import { demoApi, demoEnabled } from './demo.js';

const TOKEN_KEY = 'attendance.sessionToken';
let token = null;
try { token = localStorage.getItem(TOKEN_KEY); } catch { /* storage unavailable */ }

export const hasToken = () => !!token;
export function setToken(value) {
  token = value;
  try { value ? localStorage.setItem(TOKEN_KEY, value) : localStorage.removeItem(TOKEN_KEY); } catch { /* memory only */ }
}

const failure = (code) => Object.assign(new Error(code), { code });

export async function api(action, { body, params = {} } = {}) {
  if (demoEnabled()) return demoApi(action, { body, params, token });
  const query = new URLSearchParams({ action });
  Object.entries(params).forEach(([key, value]) => { if (value !== null && value !== undefined) query.set(key, value); });
  const headers = { Accept: 'application/json' };
  if (body) headers['Content-Type'] = 'application/json';
  if (token) headers['x-session-token'] = token;

  let response;
  try {
    response = await fetch(`/functions/v1/app?${query}`, {
      method: body ? 'POST' : 'GET', headers, credentials: 'same-origin', body: body && JSON.stringify(body),
    });
  } catch {
    throw failure('network_error');
  }
  const data = await response.json().catch(() => null);
  if (!response.ok || !data || data.error) throw failure(typeof data?.error === 'string' ? data.error : 'request_failed');
  return data;
}

/** Reads every page of a paged action. */
export async function apiAll(action, params = {}, maxPages = 50) {
  let items = [];
  let offset = 0;
  for (let i = 0; i < maxPages && offset !== null; i += 1) {
    const data = await api(action, { params: { ...params, offset } });
    items = [...items, ...(data.items || [])];
    offset = data.hasMore ? data.nextOffset ?? null : null;
  }
  return items;
}
