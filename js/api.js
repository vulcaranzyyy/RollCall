import { demoApi, demoEnabled } from './demo.js';

export const TOKEN_KEY = 'attendance.sessionToken';
// On the real site the sign-in is a cookie that scripts cannot read. What is kept here is only "somebody signed in before".
let token = null;
try { token = localStorage.getItem(TOKEN_KEY); } catch { /* storage unavailable */ }

export const hasToken = () => !!token;
export function setToken(value = 'cookie') {
  token = value;
  try { value ? localStorage.setItem(TOKEN_KEY, value) : localStorage.removeItem(TOKEN_KEY); } catch { /* memory only */ }
}

const PATIENCE_MS = 15000;
const failure = (code) => Object.assign(new Error(code), { code });

export async function api(action, { body, params = {} } = {}) {
  if (demoEnabled()) return demoApi(action, { body, params, token });
  const query = new URLSearchParams({ action });
  Object.entries(params).forEach(([key, value]) => { if (value !== null && value !== undefined) query.set(key, value); });
  const headers = { Accept: 'application/json' };
  if (body) headers['Content-Type'] = 'application/json';

  // On bad internet a request can hang for minutes. The answer is read within the same time.
  const stop = new AbortController();
  const timer = setTimeout(() => stop.abort(), PATIENCE_MS);
  let response;
  let data;
  try {
    response = await fetch(`/functions/v1/app?${query}`, {
      method: body ? 'POST' : 'GET', headers, credentials: 'same-origin', body: body && JSON.stringify(body), signal: stop.signal,
    });
    data = await response.json().catch((error) => { if (error.name === 'SyntaxError') return null; throw error; });
  } catch {
    throw failure('network_error');
  } finally {
    clearTimeout(timer);
  }
  if (!response.ok || !data || data.error) throw failure(typeof data?.error === 'string' ? data.error : 'request_failed');
  return data;
}

/** No internet, or a server that did not manage: the same thing may be tried again. */
export const isNoAnswer = ({ code }) => !code || code === 'network_error' || code === 'request_failed';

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
