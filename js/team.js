// What one kelompok has on a day, who may be scanned now, and who came. Pure rules, shared with the server.
import { dayKey, expects, isFarFrom, isPractice, lettersAt, sessionsFor, sessionStart } from './schedule.js';
import { isMistake } from './attendance.js';

const HISTORY_DAYS = 92; // about one quarter
const DAY_MS = 86400000;

/** The Mass or practice this kelompok can be scanned for now: today, at most two hours from its start. */
export function scanNow(members, overrides = {}, now = Date.now()) {
  const day = dayKey(new Date(now));
  const distance = (session) => Math.abs(now - sessionStart(day, session));
  const [session] = sessionsFor(day)
    .filter((one) => !isFarFrom(day, one, now) && members.some(expects(day, one, overrides)))
    .sort((a, b) => distance(a) - distance(b));
  return session ? { day, session } : null;
}

/** Past Masses and practices of a kelompok, newest first. One that nobody at all was marked for was never recorded, so it is left out. */
export function groupHistory({ members, attendance, overrides = {}, since = '', now = Date.now() }) {
  const rows = attendance.filter((row) => !isMistake(row));
  const days = Array.from({ length: HISTORY_DAYS }, (_, back) => dayKey(new Date(now - back * DAY_MS))).filter((day) => day >= since);
  return days.flatMap((day) => {
    const today = rows.filter((row) => row.day === day);
    if (!today.length) return [];
    return sessionsFor(day).reverse().flatMap((session) => {
      const present = new Set(today.filter((row) => row.mass_session === session.id).map((row) => row.participant_id));
      const isKnown = !!session.participant_ids || !!lettersAt(day, session, overrides);
      const here = members.filter((kid) => present.has(kid.id));
      // A month without a list: whoever came shows that it was theirs.
      const expected = isKnown ? members.filter(expects(day, session, overrides)) : here.length ? members : [];
      if (!present.size || !expected.length) return [];
      const ids = expected.map((kid) => kid.id);
      return [{ day, time: session.time, site: session.site, name: session.name || (isPractice(session.id) ? 'Latihan' : ''), expected: ids, here: ids.filter((id) => present.has(id)) }];
    });
  });
}
