// Sample server, part three: the PIC. A child who also looks after one group: sees who came, scans them, says thank you.
import { dayKey, expects, nextDuty, nextPractice, PRACTICE_TIME } from './schedule.js';
import { isMistake, isOpen } from './attendance.js';
import { groupOn } from './maker.js';
import { groupHistory, scanNow } from './team.js';
import { readQr } from './qr.js';

export function picActions({ save, need, id, finished, dutyReply }) {
  const groupOf = (db, user) => db.users.filter((u) => u.role !== 'supervisor' && user.group_code && u.group_code === user.group_code);
  const came = (db, child, day, session) => db.attendance.find((r) => r.participant_id === child.id && r.day === day && !isMistake(r) && (!session || r.mass_session === session.id));
  return {
    my_group(db, body, params, user) {
      const group = groupOn(db.terms, user);
      const members = groupOf(db, user);
      const event = scanNow(members, db.overrides);
      const practice = nextPractice(group, Date.now(), db.overrides);
      return {
        duty: dutyReply(nextDuty(group, db.overrides)),
        practice: practice && { day: practice, time: PRACTICE_TIME },
        scan: event && { ...dutyReply(event), expected: members.filter(expects(event.day, event.session, db.overrides)).map((u) => u.id) },
        history: groupHistory({ members, attendance: db.attendance, overrides: db.overrides, since: db.groups_since }),
        members: members.map((u) => {
          const done = finished(db, u.id);
          return {
            id: u.id, display_name: u.display_name, profile_photo: u.profile_photo, count: done.length, last_day: done[0]?.day || '',
            is_here: !!came(db, u, dayKey(), event?.session),
            can_thank: !!done[0] && u.id !== user.id && !db.thanks.some((t) => t.attendance_id === done[0].id),
          };
        }),
      };
    },
    /** The scanned code itself is sent, never an id: a PIC cannot mark a child who is not standing there. */
    scan_member(db, body, params, user) {
      const { id: childId, error } = readQr(body.code);
      need(!error, error);
      need(childId !== user.id, 'scan_self');
      const members = groupOf(db, user);
      const child = members.find((u) => u.id === childId);
      need(child, 'scan_other_group');
      const event = scanNow(members, db.overrides);
      need(event, 'scan_closed');
      need(expects(event.day, event.session, db.overrides)(child), 'scan_not_listed');
      const known = came(db, child, event.day, event.session);
      if (known) return { record: known, is_new: false };
      need(!db.attendance.some((r) => r.participant_id === child.id && isOpen(r)), 'already_punched_in');
      const record = { id: id(), participant_id: child.id, day: event.day, mass_session: event.session.id, punch_in: new Date().toISOString(), punch_out: null, marked_by: user.id };
      save({ ...db, attendance: [...db.attendance, record] });
      return { record, is_new: true };
    },
    thank(db, body, params, user) {
      const child = db.users.find((u) => u.id === body.participant_id);
      need(user.group_code && child?.group_code === user.group_code && child.id !== user.id, 'forbidden');
      const [last] = finished(db, child.id);
      need(last, 'request_failed');
      if (!db.thanks.some((t) => t.attendance_id === last.id)) {
        save({ ...db, thanks: [...db.thanks, { attendance_id: last.id, participant_id: child.id, from_name: user.display_name, seen: false }] });
      }
      return { ok: true };
    },
  };
}
