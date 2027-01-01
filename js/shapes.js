// What every action may receive. Anything else in a request is dropped, anything wrong is refused before a rule sees it.
import { GROUPS } from './schedule.js';

const text = (max, min = 1) => (v) => typeof v === 'string' && v.length >= min && v.length <= max && !/[\u0000-\u001f\u007f]/.test(v);
const match = (pattern) => (v) => typeof v === 'string' && pattern.test(v);
const oneOf = (...values) => (v) => values.includes(v);
const list = (check, max) => (v) => Array.isArray(v) && v.length <= max && v.every(check);
const mapOf = (key, check, max) => (v) => !!v && typeof v === 'object' && !Array.isArray(v) && Object.keys(v).length <= max && Object.entries(v).every(([k, one]) => key(k) && check(one));
const maybe = (check) => Object.assign((v) => v === undefined || v === null || check(v), { isOptional: true });
const row = (shape) => (v) => !!v && typeof v === 'object' && Object.entries(shape).every(([key, check]) => check(v[key]));

const id = match(/^[\w-]{1,80}$/);
const idOrNone = match(/^[\w-]{0,80}$/);
const day = (v) => match(/^\d{4}-\d{2}-\d{2}$/)(v) && !Number.isNaN(Date.parse(`${v}T12:00:00Z`));
const time = match(/^([01]\d|2[0-3]):[0-5]\d$/);
const slot = match(/^\d{4}-\d{2}-\d{2}\|[\w-]{1,80}$/);
const letter = oneOf(...GROUPS);
const letterOrNone = oneOf('', ...GROUPS);
const name = text(64);
const password = text(100, 0);
const flag = (v) => typeof v === 'boolean';
const PEOPLE = 1000;

export const BODIES = {
  login: { username: text(64), password },
  ask_account: { display_name: name, group_code: letterOrNone, password },
  answer_request: { id, accept: flag, is_overseer: maybe(flag) },
  register: { display_name: name, group_code: maybe(letterOrNone), password },
  setup: { code: text(80), username: text(64), password },
  change_password: { old_password: password, password },
  update_profile: { profile_photo: text(120000) },
  claim_service_point: { attendance_id: id },
  scan_member: { code: text(300, 0) },
  read_code: { code: text(300, 0) },
  thank: { participant_id: id },
  punch: { participant_id: id, type: oneOf('in', 'out'), mass_session: maybe(idOrNone) },
  resolve_punch: { record_id: id, punch_out: text(40), note: maybe(text(200, 0)) },
  save_mass_group_assignment: { day, mass_session: id, group_code: letterOrNone },
  save_mass_group_assignments: { assignments: list(row({ day, mass_session: id, group_code: letter, before: maybe(letterOrNone) }), 400) },
  reset_password: { participant_id: id, password },
  save_acolyte_group: { participant_id: id, group_code: letterOrNone },
  set_pic: { participant_id: id, is_pic: flag },
  import_participants: {
    participants: list(row({ display_name: name, group_code: letterOrNone, level: maybe(text(20, 0)) }), PEOPLE),
    families: maybe(list(list(name, 20), PEOPLE)),
    staff: maybe(list(row({ name, group_code: letterOrNone }), 100)),
  },
  remove_participant: { participant_id: id },
  save_special_masses: { name: text(40, 0), days: list(day, 20), masses: list(row({ day: text(20, 0), time: text(20, 0), site: text(60, 0) }), 100), off: maybe(list(row({ day: text(20, 0), time: text(20, 0), site: text(60, 0) }), 100)) },
  save_plan: { day, mass_session: id, add: list(id, PEOPLE), remove: list(id, PEOPLE) },
  save_special_mass: { id, add: list(id, PEOPLE), remove: list(id, PEOPLE) },
  set_level: { participant_id: id, level: text(20, 0) },
  remove_special_mass: { id },
  save_groups: { from: day, to: day, members: list(row({ participant_id: id, group_code: letter }), PEOPLE), pics: list(id, GROUPS.length), is_new: maybe(flag) },
  move_in_term: { from: day, members: list(row({ participant_id: id, group_code: letter }), 40), pic: maybe(id) },
  save_duty: { duty: mapOf(slot, list(idOrNone, 10), 400), absences: maybe(mapOf(day, list(idOrNone, 100), 100)) },
  save_staff: { id: maybe(idOrNone), name, group_code: maybe(letterOrNone), is_overseer: maybe(flag) },
  remove_staff: { id },
  staff_account: { id, password },
  make_accounts: { people: list(row({ name, password, was: maybe(password) }), 10) },
  set_families: { families: list(list(id, 20), PEOPLE) },
};

export const PARAMS = {
  offset: match(/^\d{1,7}$/), participant_id: id, day, mass_session: idOrNone, since: (v) => v === '' || day(v), id, v: id,
};

/** The known fields of a body, or null when one of them is wrong. */
export function cleanBody(action, body) {
  const shape = BODIES[action] || {};
  if (!row(shape)(body)) return null;
  return Object.fromEntries(Object.keys(shape).filter((key) => body[key] !== undefined).map((key) => [key, body[key]]));
}
export function cleanParams(params) {
  const known = Object.entries(params).filter(([key]) => PARAMS[key]).map(([key, value]) => [key, String(value ?? '')]);
  return known.every(([key, value]) => PARAMS[key](value)) ? Object.fromEntries(known) : null;
}
