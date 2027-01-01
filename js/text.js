// Every word the app shows. Keep it short enough for an 8 year old.
const ERRORS = {
  invalid_credentials: 'Nama atau sandi salah. Tulis nama lengkap.',
  incorrect_password: 'Sandi lama salah.',
  too_many_tries: 'Terlalu sering. Coba lagi nanti.',
  has_account: 'Nama ini sudah punya akun.',
  not_accepted: 'Tunggu pengurus terima akunmu.',
  too_many_requests: 'Permintaan penuh. Hubungi pengurus.',
  setup_code_wrong: 'Link ini salah.',
  setup_done: 'Sudah ada pengurus. Masuk saja.',
  own_account: 'Ini akunmu. Ganti sandi di Saya.',
  already_done: 'Sudah absen di Misa ini.',
  wrong_mass: 'Misa ini bukan hari ini.',
  username_taken: 'Nama sudah dipakai.',
  invalid_username: 'Nama terlalu pendek.',
  invalid_password: 'Sandi minimal 6 huruf atau angka.',
  invalid_display_name: 'Isi nama dulu.',
  already_punched_in: 'Anak ini belum pulang dari Misa lain.',
  no_open_punch: 'Anak ini sudah pulang.',
  multiple_open_sessions: 'Ada dua catatan terbuka.',
  punch_conflict: 'Baru saja diubah orang lain.',
  invalid_punch_out: 'Jam pulang salah.',
  punch_out_before_punch_in: 'Jam pulang harus setelah jam hadir.',
  activity_not_eligible: 'Belum bisa ambil bintang.',
  login_required: 'Masuk lagi, ya.',
  forbidden: 'Tidak boleh membuka ini.',
  network_error: 'Tidak ada internet.',
  qr_unknown: 'Ini bukan QR misdinar.',
  qr_old: 'QR lama. Minta anak buka lagi.',
  scan_other_group: 'Bukan kelompokmu. Minta pengurus absen, ya.',
  scan_not_listed: 'Bukan petugas Misa ini. Minta pengurus, ya.',
  scan_self: 'Kamu diabsen pengurus, ya.',
  scan_closed: 'Belum waktunya absen.',
  qr_no_child: 'Anak ini belum terdaftar.',
  name_not_unique: 'Nama kurang lengkap.',
  no_account: 'Anak ini belum buat akun.',
  no_group: 'Pilih kelompok dulu.',
  mass_incomplete: 'Isi jam dan gerejanya dulu.',
  mass_past: 'Tanggal sudah lewat.',
  mass_exists: 'Misa ini sudah ada.',
  mass_in_use: 'Sudah ada yang hadir. Tidak bisa dihapus.',
  mass_replaced: 'Misa biasa hari ini sudah ada absennya.',
  changed_elsewhere: 'Baru diubah pengurus lain. Cek lagi.',
  storage_full: 'Memori HP penuh. Belum tersimpan.',
  staff_exists: 'Nama ini sudah ada.',
  photo_invalid: 'Pilih foto lain.',
};
export const errorText = (error) => ERRORS[error?.code] || 'Gagal. Coba lagi.';

const format = (options) => {
  const formatter = new Intl.DateTimeFormat('id-ID', { timeZone: 'Asia/Jakarta', ...options });
  return (day) => formatter.format(new Date(`${day}T12:00:00+07:00`));
};
export const weekdayName = format({ weekday: 'long' });
export const shortDate = format({ day: 'numeric', month: 'short' });
const monthName = format({ month: 'long' });
/** "April sampai Juni" */
export const quarterName = ({ from, to }) => `${monthName(from)} sampai ${monthName(to)}`;
export const clock = (time) => time.replace(':', '.');

const clockFormat = new Intl.DateTimeFormat('id-ID', {
  timeZone: 'Asia/Jakarta', hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
});
export const clockOf = (iso) => (iso ? clockFormat.format(new Date(iso)).replace(':', '.') : '');

export const firstName = (name) => String(name || '').trim().split(/\s+/)[0] || '';
/** First name, plus as much of the second name as it takes to tell two children apart. */
export function shortName(person, everybody) {
  const [first, second = ''] = person.display_name.trim().split(/\s+/);
  const twins = everybody.filter((other) => other.id !== person.id && firstName(other.display_name) === first);
  if (!twins.length || !second) return first;
  const isSameStart = twins.some((other) => other.display_name.trim().split(/\s+/)[1]?.[0] === second[0]);
  return `${first} ${isSameStart ? second : second[0]}`;
}
export const initials = (name) => {
  const parts = String(name || '?').trim().split(/\s+/);
  return (parts.length > 1 ? parts[0][0] + parts[parts.length - 1][0] : parts[0].slice(0, 2)).toUpperCase();
};

export const esc = (value) => String(value ?? '').replace(/[&<>"']/g, (c) => (
  { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]
));

/** "Kevin A" becomes "kevin_a", so a child can type their name the way they know it. */
/** A login name as people say it. */
export const plainLogin = (username) => String(username || '').replace(/_/g, ' ');
export const toUsername = (value) => String(value || '').trim().toLowerCase()
  .normalize('NFD').replace(/[^a-z0-9_\s]/g, '').replace(/\s+/g, '_').slice(0, 32);
