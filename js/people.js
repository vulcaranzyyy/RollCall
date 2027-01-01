// Names: reading a pasted list and matching a child to that list.
import { GROUPS } from './schedule.js';
import { toUsername } from './text.js';

/** For pengurus only: a child never sees this. PMB are the newest. An empty level is an ordinary misdinar. */
export const LEVELS = [['senior', 'Senior'], ['', 'Misdinar'], ['pmb', 'PMB']];
const MAX_NAME = 64;
export const sameName = (name) => String(name || '').normalize('NFD').replace(/[^\p{L}\s]/gu, '').trim().toLowerCase().replace(/\s+/g, ' ');

// "Budi 110810 ganti 081110": the first password was wrong, so it is replaced where it is still in use.
const ACCOUNT = /^(.+?)[\s,;:-]+(\d{6})(?:\s+ganti\s+(\d{6}))?$/i;
const LEVEL_MARK = /\s*\((senior|misdinar|pmb)\)$/i;
const heading = (line) => {
  const letter = (line.match(/^(?:kelompok|kelompk|klp|kel)\b[\s.:-]*([a-z])\b/i) || line.match(/^([a-z])$/i))?.[1].toUpperCase();
  if (letter) return { kind: GROUPS.includes(letter) ? 'group' : '', group: letter };
  if (/^kakak[\s/-]*(ber)?adik$/i.test(line)) return { kind: 'family' };
  if (/^akun$/i.test(line)) return { kind: 'account' };
  return /^pengurus$/i.test(line) ? { kind: 'staff' } : null;
};
/** The lines without what WhatsApp and Excel put around them: bullets, stars, numbers and invisible signs. */
const linesOf = (text) => String(text || '').split(/\r?\n/).map((line) => line.replace(/[\u200b-\u200f\u202a-\u202e\u2060\ufeff]/g, '')
  .replace(/^(?:[\s*_\-\u2013\u2014\u2022\u00b7\u25cf\u25aa\u25e6]+|\d+[.)]?\s*)+/, '').replace(/[\s*_:]+$/, '').replace(/\s+/g, ' '));

/** What would silently put a child in the wrong kelompok, in words for the pengurus. Empty when the list is clear. */
export function listProblem(text) {
  const seen = new Map();
  let group = '';
  let kind = '';
  for (const line of linesOf(text)) {
    const next = heading(line);
    kind = next ? next.kind : kind;
    if (!next && kind === 'account' && line && !line.startsWith('#') && !ACCOUNT.test(line)) return `Tulis nama, lalu 6 angka: ${line.slice(0, 40)}`;
    if (next?.kind === '') return `Kelompok ${next.group} tidak ada.`;
    if (!next && /^(kelompok|kel|klp|pengurus|kakak)\b/i.test(line)) return `Baris ini tidak jelas: ${line.slice(0, 40)}`;
    if (next) { group = next.group || ''; continue; }
    if (!group || !line || line.startsWith('#')) continue;
    const name = line.replace(LEVEL_MARK, '');
    const other = seen.get(sameName(name));
    if (other && other !== group) return `${name} ada di kelompok ${other} dan ${group}.`;
    seen.set(sameName(name), group);
  }
  return '';
}

/**
 * Reads a pasted list. "Kelompok A" is followed by one name per line, "Budi Santoso (PMB)" also gives the level.
 * "Kakak adik" is followed by "Budi Santoso + Siti Santoso", "Pengurus" by "Ayu (A)", "Akun" by "Budi Santoso 010215": the first password. Numbers in front and lines with # are skipped.
 */
export function parseList(text) {
  let part = { kind: '' };
  const list = { participants: [], families: [], staff: [], accounts: [] };
  for (const clean of linesOf(text)) {
    const next = heading(clean);
    if (next) { part = next; continue; }
    if (!clean || clean.startsWith('#')) continue;
    if (part.kind === 'family') {
      const names = clean.split('+').map((name) => name.trim()).filter(Boolean);
      if (names.length > 1) list.families.push(names);
    } else if (part.kind === 'staff') {
      const [, name, letter = ''] = clean.match(/^(.+?)(?:\s*\(([a-z])\))?$/i);
      if (name.length <= MAX_NAME) list.staff.push({ name, group_code: GROUPS.includes(letter.toUpperCase()) ? letter.toUpperCase() : '' });
    } else if (part.kind === 'account') {
      const [, name, password, was] = clean.match(ACCOUNT) || [];
      if (name && name.length <= MAX_NAME) list.accounts.push({ name, password, ...(was ? { was } : {}) });
    } else if (part.kind === 'group') {
      const level = clean.match(LEVEL_MARK)?.[1].toLowerCase();
      const name = clean.replace(LEVEL_MARK, '');
      if (name.length <= MAX_NAME) list.participants.push({ display_name: name, group_code: part.group, ...(level ? { level: level === 'misdinar' ? '' : level } : {}) });
    }
  }
  return list;
}

/**
 * Whose account a typed name means: a login name, else the whole name, else the only one it can be.
 * Two people with the same words mean nobody, so "Budi" alone is not enough when there are more.
 */
export function whoLogsIn(users, typed) {
  const accounts = users.filter((user) => user.username);
  const direct = accounts.find((user) => user.username === toUsername(typed));
  if (direct) return direct;
  const wordsOf = (name) => sameName(String(name || '').replace(/_/g, ' ')).split(' ').filter(Boolean);
  const mine = wordsOf(typed);
  if (!mine.length) return undefined;
  const holds = (some, all) => some.length > 0 && some.every((word) => all.includes(word));
  const ways = [(listed) => listed.join(' ') === mine.join(' '), (listed) => holds(mine, listed), (listed) => holds(listed, mine)];
  const found = ways.map((way) => accounts.filter((user) => way(wordsOf(user.display_name)))).find((list) => list.length) || [];
  return found.length === 1 ? found[0] : undefined;
}

/** The children who can be meant by a typed name: the same name, else one that holds all words of the other. With the wrong kelompok only the whole name counts. */
function findByName(users, name, group) {
  const typed = sameName(name);
  if (!typed) return [];
  const isExact = (user) => sameName(user.display_name) === typed;
  const holds = (some, all) => some.every((word) => all.includes(word));
  const mates = users.filter((user) => user.group_code === group);
  const exact = mates.filter(isExact);
  if (exact.length) return exact;
  const similar = mates.filter((user) => {
    const [mine, listed] = [typed.split(' '), sameName(user.display_name).split(' ')];
    // An entry of one word, "Maria", can be any Maria: a double entry is better than somebody else's attendance.
    return holds(mine, listed) || (listed.length > 1 && holds(listed, mine));
  });
  return similar.length || !typed.includes(' ') ? similar : users.filter(isExact);
}
/** Children on the pasted list who have no account yet. */
export const matchRoster = (users, name, group) => findByName(users.filter((user) => !user.username), name, group);
/** Accounts a request may really belong to: somebody who forgot the password and asks again. One shared word says nothing. */
export const similarAccounts = (users, name) => {
  const words = (text) => [...new Set(sameName(text).split(' ').filter(Boolean))];
  const mine = words(name);
  return users.filter((user) => {
    const listed = words(user.display_name);
    const shared = listed.filter((word) => mine.includes(word)).length;
    return user.username && shared === Math.min(mine.length, listed.length) && (shared > 1 || mine.length === listed.length);
  });
};
