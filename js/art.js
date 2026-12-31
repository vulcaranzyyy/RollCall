// Icons and the burst behind a new star.
const ICONS = {
  home: '<path d="M12 2.6 2.8 10.4c-.9.8-.4 2.2.8 2.2H5V19a2 2 0 0 0 2 2h3v-5a2 2 0 0 1 4 0v5h3a2 2 0 0 0 2-2v-6.4h1.400c1.200 0 1.700-1.400.8-2.200Z"/>',
  star: '<path d="m12 2 2.900 6.200 6.800.8-5 4.700 1.300 6.700L12 17.100l-6 3.300 1.300-6.700-5-4.700 6.800-.8Z" stroke="currentColor" stroke-width="1.600" stroke-linejoin="round"/>',
  heart: '<path d="M12 21S2 14.500 2 8a5.500 5.500 0 0 1 10-3.200A5.500 5.500 0 0 1 22 8c0 6.500-10 13-10 13Z"/>',
  person: '<circle cx="12" cy="7.500" r="4.800"/><path d="M3 21a9 7.500 0 0 1 18 0Z"/>',
  people: '<circle cx="8.500" cy="8" r="4"/><path d="M1 20a7.500 6.500 0 0 1 15 0Z"/><circle cx="17" cy="9" r="3"/><path d="M17.800 20H23a6 5.500 0 0 0-7.600-5.300 8 8 0 0 1 2.400 5.300Z"/>',
  calendar: '<path d="M7 2a1.500 1.500 0 0 0-1.500 1.500V4H5a3 3 0 0 0-3 3v1.500h20V7a3 3 0 0 0-3-3h-.500v-.500a1.500 1.500 0 0 0-3 0V4h-7v-.500A1.500 1.500 0 0 0 7 2ZM2 10.500V19a3 3 0 0 0 3 3h14a3 3 0 0 0 3-3v-8.500Z"/>',
  check: '<path d="m4.500 12.500 5 5 10-11" fill="none" stroke="currentColor" stroke-width="4" stroke-linecap="round" stroke-linejoin="round"/>',
  plus: '<path d="M12 4v16M4 12h16" fill="none" stroke="currentColor" stroke-width="4" stroke-linecap="round"/>',
  close: '<path d="m6 6 12 12M18 6 6 18" fill="none" stroke="currentColor" stroke-width="3.500" stroke-linecap="round"/>',
  qr: '<path d="M3 3h7v7H3zM14 3h7v7h-7zM3 14h7v7H3z" fill="none" stroke="currentColor" stroke-width="2.600" stroke-linejoin="round"/><path d="M13 13h4v4h-4zM18 18h4v4h-4zM18 13h4v3h-4zM13 19h3v3h-3z"/>',
  search: '<path d="M10.500 3.500a7 7 0 1 1 0 14 7 7 0 0 1 0-14ZM16 16l5 5" fill="none" stroke="currentColor" stroke-width="2.800" stroke-linecap="round"/>',
  eye: '<path d="M12 5C6 5 2 12 2 12s4 7 10 7 10-7 10-7-4-7-10-7Z"/><circle cx="12" cy="12" r="3.800" fill="#fff"/>',
  eyeOff: '<path d="M2 11q10 9 20 0M5 14l-2 3M12 16v3.500M19 14l2 3" fill="none" stroke="currentColor" stroke-width="2.800" stroke-linecap="round"/>',
  camera: '<path d="M8.500 4 7 6.500H4.500a2.500 2.500 0 0 0-2.500 2.500v8.500A2.500 2.500 0 0 0 4.500 20h15a2.500 2.500 0 0 0 2.500-2.500V9a2.500 2.500 0 0 0-2.500-2.500H17L15.500 4Z"/><circle cx="12" cy="13" r="3.800" fill="#fff"/>',
};
export const icon = (name) => `<svg class="icon" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">${ICONS[name]}</svg>`;

const PARTY_COLOURS = ['#ffc21a', '#ffffff'];
export function confetti(count = 18) {
  return Array.from({ length: count }, (_, i) => {
    const angle = (i * 137.5 * Math.PI) / 180;
    const reach = 120 + (i % 6) * 34;
    return `<i style="--x:${Math.round(Math.cos(angle) * reach)}px;--y:${Math.round(Math.sin(angle) * reach)}px;--r:${i * 47}deg;background:${PARTY_COLOURS[i % 2]}"></i>`;
  }).join('');
}
