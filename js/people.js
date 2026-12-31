// Names: reading a pasted list, matching a child to that list, and finding a free login name.
import { api } from './api.js';
import { GROUPS } from './schedule.js';
import { firstName, toUsername } from './text.js';

/** For pengurus only: a child never sees this. PMB are the newest. An empty level is an ordinary misdinar. */
export const LEVELS = [['senior', 'Senior'], ['', 'Misdinar'], ['pmb', 'PMB']];
const MAX_NAME = 64;
export const sameName = (name) => String(name || '').normalize('NFD').replace(/[^\p{L}\s]/gu, '').trim().toLowerCase().replace(/\s+/g, ' ');

const LEVEL_MARK = /\s*\((senior|misdinar|pmb)\)$/i;
const heading = (line) => {
  const letter = line.match(/^kelompok\s+([a-z])\b/i)?.[1].toUpperCase();
  if (letter) return { kind: GROUPS.includes(letter) ? 'group' : '', group: letter };
  if (/^kakak adik$/i.test(line)) return { kind: 'family' };
  return /^pengurus$/i.test(line) ? { kind: 'staff' } : null;
};
/**
 * Reads a pasted list. "Kelompok A" is followed by one name per line, "Budi Santoso (PMB)" also gives the level.
 * "Kakak adik" is followed by "Budi Santoso + Siti Santoso", "Pengurus" by "Ayu (A)". Numbers in front and lines with # are skipped.
 */
export function parseList(text) {
  let part = { kind: '' };
  const list = { participants: [], families: [], staff: [] };
  for (const line of String(text || '').split(/\r?\n/)) {
    const clean = line.trim().replace(/^\d+[.)]?\s*/, '').replace(/\s+/g, ' ');
    const next = heading(clean);
    if (next) { part = next; continue; }
    if (!clean || clean.startsWith('#')) continue;
    if (part.kind === 'family') {
      const names = clean.split('+').map((name) => name.trim()).filter(Boolean);
      if (names.length > 1) list.families.push(names);
    } else if (part.kind === 'staff') {
      const [, name, letter = ''] = clean.match(/^(.+?)(?:\s*\(([a-z])\))?$/i);
      if (name.length <= MAX_NAME) list.staff.push({ name, group_code: GROUPS.includes(letter.toUpperCase()) ? letter.toUpperCase() : '' });
    } else if (part.kind === 'group') {
      const level = clean.match(LEVEL_MARK)?.[1].toLowerCase();
      const name = clean.replace(LEVEL_MARK, '');
      if (name.length <= MAX_NAME) list.participants.push({ display_name: name, group_code: part.group, ...(level ? { level: level === 'misdinar' ? '' : level } : {}) });
    }
  }
  return list;
}

/** Children on the pasted list who have no account yet and whose name holds every word that was typed. */
export function matchRoster(users, name, group) {
  const typed = sameName(name);
  const waiting = users.filter((user) => !user.username && user.group_code === group);
  const exact = waiting.filter((user) => sameName(user.display_name) === typed);
  if (exact.length || !typed) return exact;
  return waiting.filter((user) => {
    const words = sameName(user.display_name).split(' ');
    return typed.split(' ').every((word) => words.includes(word));
  });
}

/** Makes a child's account under the first free login name. The reply is signed in as that child. */
export async function createAccount({ name, group, password }) {
  const base = toUsername(firstName(name)).padEnd(3, '0');
  const choices = [base, toUsername(name), ...[2, 3, 4, 5, 6, 7, 8, 9].map((n) => `${base.slice(0, 30)}${n}`)];
  for (const username of new Set(choices.filter((choice) => choice.length >= 3))) {
    try {
      return await api('register', { body: { username, password, display_name: name, group_code: group, role: 'participant' } });
    } catch (error) {
      if (error.code !== 'username_taken') throw error;
    }
  }
  throw Object.assign(new Error('username_taken'), { code: 'username_taken' });
}
