// Which Mass a pengurus is responsible for. Pure rules: the page is in coordinator.js and signup.js.
import { dayKey, findSession, isOver, isPractice, sessionsFor, slotKey, upcomingRota } from './schedule.js';

const DAY_MS = 86400000;
const WEEK_DAYS = 7;

/** A Mass on its day, from `day|session id`. Null when it was removed meanwhile. */
export function massAt(key) {
  const [day, id] = key.split('|');
  const session = findSession(id);
  return session && { ...session, day };
}

/** The Masses of the next seven days that are not over yet. */
export const comingMasses = (now = Date.now()) => Array.from({ length: WEEK_DAYS }, (_, i) => dayKey(new Date(now + i * DAY_MS)))
  .flatMap((day) => sessionsFor(day).map((session) => ({ ...session, day })))
  .filter((mass) => !isPractice(mass.id) && !isOver(mass.day, mass, now));

export const findMe = (staff, username) => staff.find((person) => username && person.username === username) || null;
/** The pengurus on duty at a Mass. Who was removed from the list does not count. */
export const guardsAt = ({ staff, duty }, key) => (duty[key] || []).map((id) => staff.find((person) => person.id === id)).filter(Boolean);

/**
 * The next Mass of the signed-in pengurus that is not over: where they stand guard, else the next one of their kelompok.
 * Null for a pendamping and for whoever has neither: they choose.
 */
export function myMass({ staff, duty, overrides }, username, now = Date.now()) {
  const me = findMe(staff, username);
  if (!me || me.is_overseer) return null;
  const coming = upcomingRota(overrides, new Date(now)).filter((slot) => !isOver(slot.day, slot.session, now));
  const isGuard = (slot) => guardsAt({ staff, duty }, slotKey(slot.day, slot.session.id)).includes(me);
  const slot = coming.find(isGuard) || coming.find((one) => me.group_code && one.group === me.group_code);
  return slot ? { ...slot.session, day: slot.day } : null;
}
