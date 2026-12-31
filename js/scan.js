// The camera of a coordinator or PIC: one child after another until "Selesai".
import { esc } from './text.js';
import { icon } from './art.js';
import { avatar } from './ui.js';

const LOOK_EVERY_MS = 150;
const RESULT_MS = 2500;
const LONGEST_SIDE = 640;
const CAMERA_WORDS = {
  NotAllowedError: 'Izinkan kamera di pengaturan HP, lalu coba lagi.',
  NotFoundError: 'HP ini tidak punya kamera.',
  NotReadableError: 'Kamera sedang dipakai aplikasi lain.',
};

/** onCode(text) answers { ok, person, message }. noCamera says what to do instead. */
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

  function look() {
    if (!video.videoWidth) return '';
    const scale = Math.min(1, LONGEST_SIDE / Math.max(video.videoWidth, video.videoHeight));
    canvas.width = Math.round(video.videoWidth * scale);
    canvas.height = Math.round(video.videoHeight * scale);
    pen.drawImage(video, 0, 0, canvas.width, canvas.height);
    const { data, width, height } = pen.getImageData(0, 0, canvas.width, canvas.height);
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
        const { ok, person, message } = await onCode(text);
        // A known child who could not be saved (no internet) may be tried again.
        lastText = person && !ok ? '' : text;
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
