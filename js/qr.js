// What a child's QR says: who it is and when it was drawn. No name or password is in it.
// ponytail: unsigned, so it proves nothing by itself; the real server must sign it (API-CHANGES.md, 9).
const PREFIX = 'MISDINAR1';
const FRESH_MS = 2 * 60 * 1000;

export const qrText = (id, now = Date.now()) => `${PREFIX}|${id}|${Math.floor(now / 1000).toString(36)}`;

/** Reads a scanned text. An old code is refused, so a screenshot sent to a friend does not work. */
export function readQr(text, now = Date.now()) {
  const [prefix, id, stamp, extra] = String(text || '').split('|');
  if (prefix !== PREFIX || extra !== undefined || !/^[\w-]{1,64}$/.test(id || '') || !/^[0-9a-z]{1,9}$/.test(stamp || '')) return { error: 'qr_unknown' };
  if (Math.abs(now - parseInt(stamp, 36) * 1000) > FRESH_MS) return { error: 'qr_old' };
  return { id };
}

/** A picture, not SVG markup, so a browser's dark mode leaves the black and white alone. */
export async function qrPicture(text) {
  const { default: qrcode } = await import('./vendor/qrcode.js');
  const code = qrcode(0, 'M');
  code.addData(text);
  code.make();
  return code.createDataURL(8, 32);
}
