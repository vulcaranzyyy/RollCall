// The server says "changed" the moment something changes for this phone. Without it the minute refresh still works.
import { demoEnabled } from './demo.js';

const FIRST_WAIT_MS = 2000;
const LONGEST_WAIT_MS = 60000;
const SIGNED_OUT = 4001;
let socket = null;
let timer = 0;
let wait = FIRST_WAIT_MS;
let isWanted = false;

function open(onChange) {
  clearTimeout(timer);
  if (!isWanted || socket || document.hidden) return;
  const mine = new WebSocket(`${location.origin.replace(/^http/, 'ws')}/functions/v1/live`);
  socket = mine;
  mine.addEventListener('open', () => { wait = FIRST_WAIT_MS; });
  mine.addEventListener('message', onChange);
  mine.addEventListener('close', ({ code }) => {
    if (socket !== mine) return;
    socket = null;
    if (code === SIGNED_OUT) { onChange(); return; }
    // Not all phones at the same moment when the server comes back.
    timer = setTimeout(() => open(onChange), wait * (1 + Math.random()));
    wait = Math.min(wait * 2, LONGEST_WAIT_MS);
  });
}
export const isLive = () => socket?.readyState === WebSocket.OPEN;
export function listen(onChange) {
  if (demoEnabled()) return;
  isWanted = true;
  open(onChange);
}
export function stopListening() {
  isWanted = false;
  clearTimeout(timer);
  const old = socket;
  socket = null;
  old?.close();
}
