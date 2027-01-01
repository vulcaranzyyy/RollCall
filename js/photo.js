// Crops a picked photo to a small square so it fits in the profile field.
const SIDE = 256;
const MAX_FILE = 40 * 1024 * 1024;
const MAX_LENGTH = 120000;
const invalid = () => Object.assign(new Error('photo_invalid'), { code: 'photo_invalid' });

export async function readPhoto(file) {
  if (!/^image\/(png|jpeg|webp)$/.test(file.type) || file.size > MAX_FILE) throw invalid();
  const image = await createImageBitmap(file).catch(() => { throw invalid(); });
  const side = Math.min(image.width, image.height);
  const canvas = Object.assign(document.createElement('canvas'), { width: SIDE, height: SIDE });
  canvas.getContext('2d').drawImage(image, (image.width - side) / 2, (image.height - side) / 2, side, side, 0, 0, SIDE, SIDE);
  const photo = [0.8, 0.6, 0.4].map((quality) => canvas.toDataURL('image/jpeg', quality)).find((url) => url.length <= MAX_LENGTH);
  if (!photo) throw invalid();
  return photo;
}
