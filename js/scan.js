// The camera of a coordinator or PIC: one child after another until "Selesai".
import { esc } from './text.js';
import { icon } from './art.js';
import { avatar } from './ui.js';

const LOOK_EVERY_MS = 100;
const RESULT_MS = 2500;
const SLOW_MS = 400;
const LONGEST_SIDE = 640;
const CAMERA_WORDS = {
  NotAllowedError: 'Izinkan kamera di pengaturan HP, lalu coba lagi.',
  NotFoundError: 'HP ini tidak punya kamera.',
  NotReadableError: 'Kamera sedang dipakai aplikasi lain.',
};

/** Grey, each dot the average of its 3 by 3 neighbours: takes out the noise of a camera in a dim church. */
export function smooth({ data, width, height }) {
  const grey = new Uint16Array(width * height);
  for (let i = 0; i < grey.length; i += 1) grey[i] = (data[i * 4] * 77 + data[i * 4 + 1] * 151 + data[i * 4 + 2] * 28) >> 8;
  const out = new Uint8ClampedArray(data.length).fill(255);
  for (let y = 1; y < height - 1; y += 1) {
    for (let x = 1; x < width - 1; x += 1) {
      const i = y * width + x;
      const [up, down] = [i - width, i + width];
      const mean = (grey[up - 1] + grey[up] + grey[up + 1] + grey[i - 1] + grey[i] + grey[i + 1] + grey[down - 1] + grey[down] + grey[down + 1]) / 9;
      out[i * 4] = out[i * 4 + 1] = out[i * 4 + 2] = mean;
    }
  }
  return { data: out, width, height };
}

/** onCode(text) answers { ok, person, message, again }; again means the same code may be tried once more, as after no internet. noCamera says what to do instead. */
export function openScanner(place, onCode, noCamera = 'Tekan nama anak saja.') {
  const dialog = document.createElement('dialog');
  dialog.className = 'scanner';
  dialog.setAttribute('aria-label', 'Scan QR');
  dialog.innerHTML = `<video playsinline muted></video><span class="aim" aria-hidden="true"></span>
    <h2>${esc(place)}</h2><div class="scan-say" role="status" aria-live="assertive"></div>
    <button type="button" class="big">Selesai</button>`;
  document.body.append(dialog);
  const video = dialog.querySelector('video');
  const say = dialog.querySelector('.scan-say');
  const canvas = document.createElement('canvas');
  const pen = canvas.getContext('2d', { willReadFrequently: true });
  const sound = window.AudioContext ? new AudioContext() : null;
  let stream = null;
  let lastText = '';
  let run = 0;
  let looks = 0;

  const show = (html, kind = '') => { say.className = `scan-say ${kind}`; say.innerHTML = html; };
  const ready = () => show('<p>Arahkan ke QR anak</p>');
  const wait = (ms) => new Promise((done) => { setTimeout(done, ms); });

  function beep(ok) {
    navigator.vibrate?.(ok ? 60 : [60, 60, 60]);
    if (!sound) return;
    const tone = sound.createOscillator();
    const volume = sound.createGain();
    tone.frequency.value = ok ? 880 : 220;
    volume.gain.value = 0.15;
    tone.connect(volume).connect(sound.destination);
    tone.start();
    tone.stop(sound.currentTime + 0.15);
  }

  /** The largest square of the camera picture around the white frame. */
  function aimed() {
    const [w, h] = [video.videoWidth, video.videoHeight];
    const side = Math.min(w, h);
    const [screen, aim] = [video.getBoundingClientRect(), dialog.querySelector('.aim').getBoundingClientRect()];
    const zoom = Math.max(screen.width / w, screen.height / h) || 1;
    const from = (size, middle, start, length) => Math.max(0, Math.min(size - side, size / 2 + (middle - start - length / 2) / zoom - side / 2));
    return [from(w, aim.left + aim.width / 2, screen.left, screen.width), from(h, aim.top + aim.height / 2, screen.top, screen.height), side, side];
  }
  /** Looks in three ways in turn: at the frame, at the frame without noise, at everything. */
  function look() {
    if (!video.videoWidth) return '';
    const way = looks % 3;
    looks += 1;
    const area = way < 2 ? aimed() : [0, 0, video.videoWidth, video.videoHeight];
    const scale = Math.min(1, LONGEST_SIDE / Math.max(area[2], area[3]));
    canvas.width = Math.round(area[2] * scale);
    canvas.height = Math.round(area[3] * scale);
    pen.drawImage(video, ...area, 0, 0, canvas.width, canvas.height);
    const plain = pen.getImageData(0, 0, canvas.width, canvas.height);
    const { data, width, height } = way === 1 ? smooth(plain) : plain;
    return window.jsQR(data, width, height)?.data || '';
  }

  function stop() {
    run += 1;
    stream?.getTracks().forEach((track) => track.stop());
    stream = null;
  }

  async function start() {
    stop();
    const mine = run;
    ready();
    try {
      if (!navigator.mediaDevices?.getUserMedia) throw new Error('no camera here');
      await import('./vendor/jsqr.js');
      const found = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment', width: { ideal: 1280 } } });
      if (mine !== run) { found.getTracks().forEach((track) => track.stop()); return; }
      stream = found;
      video.srcObject = stream;
      await video.play();
    } catch (error) {
      if (mine === run) show(`<h1>Kamera tidak bisa dibuka</h1><p>${CAMERA_WORDS[error.name] || noCamera}</p>`, 'bad');
      return;
    }
    while (mine === run) {
      const text = look();
      // The same phone held still is one scan, not many.
      if (text && text !== lastText) {
        const slow = setTimeout(() => { if (mine === run) show('<p>Sebentar</p>'); }, SLOW_MS);
        const { ok, person, message, again } = await onCode(text).finally(() => clearTimeout(slow));
        lastText = again ? '' : text;
        if (mine !== run) return;
        beep(ok);
        show(`${person ? avatar(person, 'xl') : `<span class="scan-mark">${icon(ok ? 'check' : 'close')}</span>`}<div>${person ? `<h1>${esc(person.display_name)}</h1>` : ''}<p>${esc(message)}</p></div>`, ok ? 'good' : 'bad');
        await wait(RESULT_MS);
        if (mine === run) ready();
      }
      await wait(LOOK_EVERY_MS);
    }
  }

  // Phones freeze the camera in the background, so it is started again on return.
  const onVisible = () => (document.hidden ? stop() : start());
  document.addEventListener('visibilitychange', onVisible);
  dialog.querySelector('button').addEventListener('click', () => dialog.close());
  dialog.addEventListener('close', () => {
    stop();
    document.removeEventListener('visibilitychange', onVisible);
    sound?.close();
    dialog.remove();
  });
  dialog.showModal();
  start();
}
