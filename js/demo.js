// Sample parish kept in this browser, with the same rules as the real server. The real site ships without this file.
import { dayKey, sessionsFor, slotKey, upcomingRota } from './schedule.js';
import { SAMPLE_KIDS, SAMPLE_LEVELS, sampleCrowd, sampleStaff } from './demo-sample.js';
import { ActionError, createActions } from './actions.js';
import { qrText, readQr } from './qr.js';

const KEY = 'rollcall.demo-v11';
const iso = (ms) => new Date(ms).toISOString();

export function demoEnabled() {
  const { hostname } = window.location;
  return ['localhost', '127.0.0.1', '::1'].includes(hostname)
    || hostname.endsWith('.github.io') || hostname.endsWith('.vercel.app');
}

function pastWeekends(count) {
  const days = [];
  for (let back = 1; days.length < count; back += 1) {
    const day = dayKey(new Date(Date.now() - back * 86400000));
    if ([0, 6].includes(new Date(`${day}T12:00:00+07:00`).getUTCDay())) days.push(day);
  }
  return days;
}

function seed() {
  const today = dayKey();
  const now = Date.now();
  const session = (sessionsFor(today)[0] || upcomingRota()[0].session).id; // no Mass today: the next one, as on the attendance page
  const staff = sampleStaff();
  const [next] = upcomingRota();
  const users = [
    { id: 'demo-supervisor', staff_id: staff[6].id, username: 'pengurus', display_name: 'Pengurus', role: 'supervisor', password: 'contoh123' },
    { id: 'demo-admin', username: 'admin', display_name: 'Admin', role: 'supervisor', password: '123456' },
    ...SAMPLE_KIDS.map(([username, name, group, , password = 'contoh123']) => ({
      id: `demo-${username}`, username, display_name: name, role: username === 'pic' ? 'pic' : 'participant', password, group_code: group, level: SAMPLE_LEVELS[username] || '', family: '',
    })),
    ...sampleCrowd(),
  ];
  const past = SAMPLE_KIDS.flatMap(([username, , , count]) => pastWeekends(count).map((day, i) => {
    const mass = sessionsFor(day)[0];
    const start = Date.parse(`${day}T${mass.time}:00+07:00`) - 600000;
    return { id: `demo-past-${username}-${i}`, participant_id: `demo-${username}`, day, mass_session: mass.id, punch_in: iso(start), punch_out: iso(start + 5400000) };
  }));
  return {
    users,
    attendance: [
      { id: 'demo-budi-today', participant_id: 'demo-budi', day: today, mass_session: session, punch_in: iso(now - 42 * 60000), punch_out: null },
      { id: 'demo-siti-today', participant_id: 'demo-siti', day: today, mass_session: session, punch_in: iso(now - 100 * 60000), punch_out: iso(now - 20 * 60000) },
      ...past,
    ],
    claims: past.map((record) => ({ attendance_id: record.id, participant_id: record.participant_id })),
    overrides: {},
    thanks: [],
    specials: [],
    terms: [],
    staff,
    duty: { [slotKey(next.day, next.session.id)]: [staff[6].id, staff[1].id] }, // the sample pengurus and one more; admin has no Mass and chooses
    absences: {},
    plans: [],
    requests: [{ id: 'demo-ask', display_name: 'Gita Anggrek', group_code: 'H', password: 'contoh123', day: today }, { id: 'demo-ask-2', display_name: 'Frater Contoh', group_code: '', password: 'contoh123', day: today }],
  };
}

let memory = null;
function load() {
  // Read every time: another tab may have saved since.
  try {
    const saved = JSON.parse(localStorage.getItem(KEY));
    if (saved?.users?.length) return saved;
  } catch { /* blocked or damaged storage */ }
  return memory || save(seed());
}
function save(data) {
  try {
    localStorage.setItem(KEY, JSON.stringify(data));
  } catch (error) {
    // Full storage must be said out loud; storage that is switched off falls back to memory.
    if (error?.name === 'QuotaExceededError') throw new ActionError('storage_full');
    memory = data;
  }
  return data;
}

// Passwords of made-up people stay readable here, and the QR is not signed. The real server does both properly.
const { run } = createActions({
  save,
  passwords: { hash: (text) => text, matches: (user, text) => !!user?.username && user.password === text },
  codes: { write: qrText, read: readQr },
  keepPhoto: (user, photo) => photo,
  isSample: true,
});

export async function demoApi(action, { body, params, token } = {}) {
  const db = load();
  const user = db.users.find((u) => u.id === token);
  const reply = run(action, { db, user, body, params });
  return action === 'login' ? { ...reply, token: reply.user.id } : reply;
}
