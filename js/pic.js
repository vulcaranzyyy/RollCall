// The PIC's extra page: their own group. They see who comes, scan the QR and say thank you; the rest is for coordinators.
import { api } from './api.js';
import { isPractice, sessionStart } from './schedule.js';
import { clock, clockOf, errorText, esc, firstName, shortDate, shortName, weekdayName } from './text.js';
import { icon } from './art.js';
import { avatar, closeSheet, head, hideToast, openSheet, toast } from './ui.js';
import { readQr } from './qr.js';
import { openScanner } from './scan.js';

export const PIC_TAB = ['team', 'people', 'Teman'];
const OPENS_BEFORE_MS = 2 * 60 * 60 * 1000; // as isFarFrom()
const PARTS = [['', 'Hari ini'], ['past', 'Kehadiran']];
const empty = { members: null, duty: null, practice: null, scan: null, history: [], failed: false, part: '' };
let team = empty;
export const resetPic = () => { team = empty; };

export async function loadPic() {
  try {
    const { members, duty, practice, scan, history } = await api('my_group');
    team = { ...team, members, duty: duty || null, practice: practice || null, scan: scan || null, history: history || [], failed: false };
  } catch {
    team = { ...team, failed: true }; // the page says so itself
  }
}

const dayText = (day) => `${weekdayName(day)} ${shortDate(day)}`;
const placeOf = ({ mass_session, name, time, site }) => (isPractice(mass_session) ? `Latihan ${clock(time)}` : `${name ? `${name} ` : ''}${clock(time)} ${site}`);

function tile(kid) {
  const { members } = team;
  return `<button type="button" class="tile${kid.is_here ? ' in' : ''}" data-do="friend" data-id="${esc(kid.id)}" data-key="friend-${esc(kid.id)}" aria-label="${esc(kid.display_name)}, ${kid.count ? `tugas ${kid.count} kali` : 'belum pernah tugas'}${kid.is_here ? ', hadir hari ini' : ''}">
    <span class="face-wrap">${avatar(kid)}${kid.is_here ? `<span class="badge">${icon('check')}</span>` : ''}</span><b>${esc(shortName(kid, members))}</b>${kid.is_here ? '<small>Hadir</small>' : kid.count ? `<small>${kid.count} kali</small>` : ''}</button>`;
}

function todayPart() {
  const { members, scan } = team;
  return `<button type="button" class="big scan" data-do="team-scan" data-key="team-scan">${icon('qr')}Scan QR</button>
    ${scan ? `<h2>${members.filter((kid) => kid.is_here && scan.expected.includes(kid.id)).length} dari ${scan.expected.length} hadir</h2>` : ''}<div class="grid">${members.map(tile).join('')}</div>`;
}

function pastPart() {
  if (!team.history.length) return '<p class="hint">Belum ada</p>';
  return `<div class="slots">${team.history.map((event, i) => `<button type="button" class="slot came" data-do="team-day" data-id="${i}" data-key="team-day-${event.day}-${event.time}">
    <span><strong>${esc(dayText(event.day))}</strong>${esc(event.name === 'Latihan' ? `Latihan ${clock(event.time)}` : placeOf(event))}</span><b>${event.here.length} dari ${event.expected.length}</b></button>`).join('')}</div>`;
}

export function picScreen(user) {
  const { members, duty, scan, failed, part } = team;
  const text = scan ? `Sekarang ${placeOf(scan)}` : duty ? `Tugas ${dayText(duty.day)}, ${placeOf(duty)}` : '';
  const chips = members?.length ? `<div class="masses">${PARTS.map(([key, label]) => `<button type="button" class="mass" data-do="team-part" data-id="${key}" data-key="team-part-${key}" aria-pressed="${part === key}">${label}</button>`).join('')}</div>` : '';
  const none = failed ? 'Tidak bisa dimuat' : members ? 'Belum ada teman' : 'Memuat';
  const body = members?.length ? (part ? pastPart() : todayPart()) : `<p class="hint">${none}</p>`;
  return `<main class="screen wide" data-screen="team">${head(user.group_code ? `Kelompok ${esc(user.group_code)}` : 'Teman', esc(text), '', chips)}
    <div class="pad">${body}</div></main>`;
}

function friendSheet(id) {
  const kid = team.members.find((member) => member.id === id);
  openSheet(kid.display_name, `${avatar(kid, 'xl')}<h2>${esc(kid.display_name)}</h2>
    <p class="hint">${kid.count ? `Tugas ${kid.count} kali, terakhir ${esc(shortDate(kid.last_day))}` : 'Belum pernah tugas'}</p>
    ${kid.can_thank ? `<button type="button" class="big heart" data-do="thank" data-id="${esc(id)}">${icon('heart')}Kirim terima kasih</button>` : ''}`);
}

function daySheet(index) {
  const event = team.history[index];
  const names = (ids) => `<ul class="duties">${ids.map((id) => `<li><b>${esc(team.members.find((kid) => kid.id === id).display_name)}</b></li>`).join('')}</ul>`;
  const away = event.expected.filter((id) => !event.here.includes(id));
  const isNow = team.scan?.day === event.day && team.scan.time === event.time && team.scan.site === event.site;
  openSheet('Kehadiran', `<h2>${esc(dayText(event.day))}</h2><div class="came-list" tabindex="0" role="group" aria-label="Nama">
    ${away.length ? `<h3>${isNow ? 'Belum' : 'Tidak'} hadir, ${away.length}</h3>${names(away)}` : ''}${event.here.length ? `<h3>Hadir, ${event.here.length}</h3>${names(event.here)}` : ''}</div>`);
}

async function thank(id) {
  const kid = team.members.find((member) => member.id === id);
  closeSheet();
  try {
    await api('thank', { body: { participant_id: id } });
    team = { ...team, members: team.members.map((member) => (member.id === id ? { ...member, can_thank: false } : member)) };
    toast(`Terkirim ke ${firstName(kid.display_name)}`);
  } catch (error) {
    toast(errorText(error), { error: true });
  }
}

/** The server decides which Mass this is and whether the child may be marked. */
async function markScanned(code, render) {
  const person = team.members.find((kid) => kid.id === readQr(code).id);
  try {
    const { is_new } = await api('scan_member', { body: { code } });
    await loadPic();
    render();
    return { ok: true, person, message: is_new ? 'Hadir' : 'Sudah hadir' };
  } catch (error) {
    // With a name the camera tries the same code again: only useful when the internet was gone.
    return { ok: false, person: error.code === 'network_error' ? person : null, message: errorText(error) };
  }
}

async function scanTeam(render) {
  hideToast();
  await loadPic(); // the page may be older than the Mass
  render();
  const { scan, failed } = team;
  if (failed) { toast(errorText({ code: 'network_error' }), { error: true }); return; }
  if (scan) { openScanner(placeOf(scan), (code) => markScanned(code, render), 'Minta pengurus absen, ya.'); return; }
  const [next] = [team.duty, team.practice].filter(Boolean).sort((a, b) => sessionStart(a.day, a) - sessionStart(b.day, b));
  const opens = next && new Date(sessionStart(next.day, next) - OPENS_BEFORE_MS).toISOString();
  openSheet('Scan QR', `<h2>Belum waktunya</h2><p class="hint">${next ? `Scan dibuka ${esc(dayText(next.day))}, jam ${clockOf(opens)}` : 'Kelompokmu belum punya jadwal'}</p>
    <button type="button" class="big" data-do="close-sheet">Oke</button>`);
}

export const picActions = (render) => ({
  friend: ({ id }) => friendSheet(id),
  thank: ({ id }) => thank(id),
  'team-part': ({ id }) => { hideToast(); team = { ...team, part: id }; render(); window.scrollTo(0, 0); },
  'team-day': ({ id }) => daySheet(id),
  'team-scan': () => scanTeam(render),
});
