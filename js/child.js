// The child's app: Tugas (home), QR (shown to the coordinator), Bintang (stars), Saya (me).
// Every screen says one thing: a picture, one sentence, at most one button.
import { api, apiAll } from './api.js';
import { dayKey, findSession, isPractice, PRACTICE_TIME } from './schedule.js';
import { isDone, isOpen, nextGoal, titleOf } from './attendance.js';
import { clock, errorText, esc, firstName, shortDate, weekdayName } from './text.js';
import { confetti, icon } from './art.js';
import { toast } from './ui.js';
import { qrPicture } from './qr.js';
import { loadPic, PIC_TAB, picScreen, resetPic } from './pic.js';

const CHILD_TABS = [['home', 'home', 'Tugas'], ['qr', 'qr', 'QR'], ['stars', 'star', 'Bintang'], ['me', 'person', 'Saya']];
export const tabsFor = (user) => (user.role === 'pic' ? [...CHILD_TABS.slice(0, 3), PIC_TAB, CHILD_TABS[3]] : CHILD_TABS);
const LOGO = '<img class="logo" src="./img/logo-misdinar.png" width="660" height="536" alt="Misdinar Santo Rafael">';
const churchPhoto = (site) => `<img class="church" src="./img/${/Pegangsaan/.test(site) ? 'pegangsaan' : 'yakobus'}.webp" alt="${esc(site)}">`;

const empty = { records: [], claimed: new Set(), points: 0, groupPoints: 0, thanks: [], duty: null, practice: '', claiming: false, failed: false, isLoaded: false };
let data = empty;
export const resetChild = () => { data = empty; qr = ''; drawnAt = 0; resetPic(); };

// Redrawn while it is on screen, because the scanner refuses an old code. The server makes the code, so nobody can make their own.
const QR_REDRAW_MS = 40000;
let qr = '';
let drawnAt = 0;
export async function drawQr() {
  if (qr && Date.now() - drawnAt < QR_REDRAW_MS) return;
  const { code } = await api('my_code');
  qr = await qrPicture(code);
  drawnAt = Date.now();
  const image = document.querySelector('.qr');
  if (image) image.src = qr;
}

export async function loadChild(user) {
  const [records, rewards, next] = await Promise.allSettled([
    apiAll('my_attendance', {}, 10), api('my_service_rewards'), api('my_next_duty'), user.role === 'pic' ? loadPic() : null,
  ]);
  // What could not be loaded stays as it was: no answer is not the same as no duty.
  const broken = [records, rewards, next].find((part) => part.status === 'rejected');
  data = {
    ...data,
    failed: !!broken,
    isLoaded: data.isLoaded || !broken,
    records: records.value || data.records,
    claimed: rewards.value ? new Set(rewards.value.claimed_attendance_ids) : data.claimed,
    points: rewards.value ? Number(rewards.value.points) || 0 : data.points,
    groupPoints: rewards.value ? Number(rewards.value.group_points) || 0 : data.groupPoints,
    thanks: rewards.value ? rewards.value.thanks_from || [] : data.thanks,
    duty: next.value ? next.value.duty || null : data.duty,
    practice: next.value ? next.value.practice || '' : data.practice,
  };
  if (broken) throw broken.reason;
}

const notLoaded = () => page(LOGO, 'Tidak bisa dimuat', '', '<button type="button" class="big" data-do="refresh">Coba lagi</button>');
const waitingStars = () => data.records.filter((r) => isDone(r) && !isPractice(r.mass_session) && !data.claimed.has(r.id));
/** Text may be one line or a list of lines. */
const page = (picture, title, text = [], button = '') => `<div class="picture">${picture}</div>
  <div class="say"><h1>${title}</h1>${[text].flat().filter(Boolean).map((line) => `<p>${line}</p>`).join('')}${button}</div>`;

const SHOW_QR = '<button type="button" class="big" data-do="tab" data-id="qr">Tunjukkan QR</button>';
const here = (name) => page(`<span class="mark">${icon('check')}</span>`, `Kamu hadir, ${name}!`,
  isPractice(data.records.find(isOpen).mass_session) ? 'Selamat latihan' : 'Setelah pulang, ambil bintang');

function myQr(name) {
  if (data.records.some(isOpen)) return here(name);
  return page(`<span class="qr-card"><img class="qr"${qr ? ` src="${qr}"` : ''} width="300" height="300" alt="QR kamu"></span>`, 'Tunjukkan ke pengurus atau PIC');
}

function home(name, user) {
  if (data.records.some(isOpen)) return here(name);
  const waiting = waitingStars().length;
  if (waiting) {
    return page(`<button type="button" class="star-big" data-do="claim" tabindex="-1" aria-hidden="true">${icon('star')}</button>`, 'Tugas selesai!', '',
      `<button type="button" class="big gold" data-do="claim" data-key="claim"${data.claiming ? ' disabled' : ''}>Ambil ${waiting > 1 ? `${waiting} ` : ''}bintang</button>`);
  }
  if (data.thanks.length) {
    return page(`<span class="mark love">${icon('heart')}</span>`, `Terima kasih, ${name}!`, `Dari ${esc(firstName(data.thanks[0]))}, PIC kelompokmu`,
      '<button type="button" class="big" data-do="thanks-seen" data-key="thanks">Sama-sama</button>');
  }
  const { practice } = data;
  const practiceText = practice && `Latihan ${practice === dayKey() ? 'hari ini' : `${esc(weekdayName(practice))} ${esc(shortDate(practice))}`} jam ${clock(PRACTICE_TIME)}`;
  const session = data.duty && (findSession(data.duty.mass_session) || data.duty);
  if (!session) return page(LOGO, 'Belum ada tugas', practiceText, SHOW_QR);
  const { day } = data.duty;
  const when = day === dayKey() ? 'hari ini' : `${esc(weekdayName(day))} ${esc(shortDate(day))}`;
  if (session.name) {
    return page(churchPhoto(session.site), `${name}, kamu tugas ${esc(session.name)}`, [`${when[0].toUpperCase()}${when.slice(1)} jam ${clock(session.time)}`, `di ${esc(session.site)}`], SHOW_QR);
  }
  return page(churchPhoto(session.site), `${name}, kamu tugas ${when}`, [`Jam ${clock(session.time)} di ${esc(session.site)}`, practiceText], SHOW_QR);
}

const LAST_DRAWN_GOAL = 12;
/** One gold star per duty and an empty one for each still missing, so a child sees how close the next goal is. */
function stars(user) {
  const { points, groupPoints } = data;
  const [goal, title] = nextGoal(points) || [0, ''];
  const total = Math.max(points, goal <= LAST_DRAWN_GOAL ? goal : 0);
  const drawn = Array.from({ length: total }, (_, i) => `<li${i < points ? '' : ' class="todo"'} style="--i:${Math.min(i, 20)}">${icon('star')}</li>`).join('');
  return page(`<ol class="stars ${total > 6 ? 'many' : ''}" aria-hidden="true">${drawn}</ol>`, points ? `${points} bintang` : 'Belum ada bintang', [
    goal && `${goal - points} lagi jadi ${title}`,
    groupPoints && `Kelompok ${esc(user.group_code)} punya ${groupPoints} bintang`,
  ]);
}

export const myTitle = () => titleOf(data.points);
export async function thanksSeen(render) {
  data = { ...data, thanks: [] };
  render();
  await api('see_thanks', { body: {} });
}

/** Photo pages are white; every other page stands on deep blue with St. Rafael behind it. */
export function childScreen(tab, meScreen, user) {
  if (tab === 'me') return `<main class="screen me" data-screen="me">${meScreen}</main>`;
  if (tab === 'team') return picScreen(user);
  const name = esc(firstName(user.display_name));
  const body = tab === 'qr' ? myQr(name) : !data.isLoaded ? notLoaded() : tab === 'stars' ? stars(user) : home(name, user);
  return `<main class="screen one ${body.includes('class="church"') ? 'photo-page' : 'deep'}" data-screen="${tab}">${body}</main>`;
}

/** Takes every waiting star, so a child never loses one by opening the app late. */
export async function claimStars(user, render) {
  if (data.claiming) return;
  data = { ...data, claiming: true };
  render();
  let earned = 0;
  const before = titleOf(data.points);
  try {
    for (const record of waitingStars()) {
      const reply = await api('claim_service_point', { body: { attendance_id: record.id } });
      earned += 1;
      data = { ...data, points: Number(reply.points) || data.points + 1, groupPoints: data.groupPoints + (reply.claimed && user.group_code ? 1 : 0), claimed: new Set([...data.claimed, record.id]) };
    }
  } catch (error) {
    toast(errorText(error), { error: true });
  }
  data = { ...data, claiming: false };
  render();
  const title = titleOf(data.points);
  if (earned) party(earned, user, title === before ? '' : title);
}

function party(earned, user, title) {
  const root = document.getElementById('party');
  root.innerHTML = `<dialog class="party" aria-label="Bintang baru"><div class="screen one deep enter"><div class="picture"><span class="burst" aria-hidden="true">${confetti()}</span><span class="star-big">${icon('star')}</span></div>
    <div class="say"><h1>${title ? `${title}!` : `+${earned} bintang`}</h1><p>${title ? `${data.points} bintang. ` : ''}Terima kasih, ${esc(firstName(user.display_name))}!</p><button type="button" class="big gold" data-do="end-party">Lanjut</button></div></div></dialog>`;
  const dialog = root.firstElementChild;
  dialog.addEventListener('close', () => { root.innerHTML = ''; });
  dialog.showModal();
}
