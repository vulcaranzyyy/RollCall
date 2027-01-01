// The big feasts: their dates are calculated, their times are a first guess that a pengurus checks.
export const YAKOBUS = 'St Yakobus';
export const PEGANGSAAN = 'Pegangsaan Dua';

const addDays = (day, count) => new Date(Date.parse(`${day}T12:00:00Z`) + count * 86400000).toISOString().slice(0, 10);

/** Easter Sunday in the Gregorian calendar (Meeus, Jones, Butcher). */
export function easterDay(year) {
  const a = year % 19;
  const b = Math.floor(year / 100);
  const c = year % 100;
  const h = (19 * a + b - Math.floor(b / 4) - Math.floor((b - Math.floor((b + 8) / 25) + 1) / 3) + 15) % 30;
  const l = (32 + 2 * (b % 4) + 2 * Math.floor(c / 4) - h - (c % 4)) % 7;
  const m = Math.floor((a + 11 * h + 22 * l) / 451);
  const n = h + l - 7 * m + 114;
  return `${year}-${String(Math.floor(n / 31)).padStart(2, '0')}-${String((n % 31) + 1).padStart(2, '0')}`;
}

const usualSunday = (day) => [[day, YAKOBUS, '08:00 11:00 17:00'], [day, PEGANGSAAN, '07:30 10:30']];
// Days counted from Easter Sunday or Christmas Day. Times: the parish's published 2026 times, and the usual
// Sunday times where none were published. For Sabtu Suci no Pegangsaan Dua time was found, so none is guessed.
const SEASONS = [
  { id: 'pekan-suci', name: 'Pekan Suci', anchor: easterDay, feasts: [
    ['Minggu Palma', [[-8, YAKOBUS, '17:00'], ...usualSunday(-7)]],
    ['Kamis Putih', [[-3, YAKOBUS, '17:00 21:00'], [-3, PEGANGSAAN, '17:30 21:00']]],
    ['Jumat Agung', [[-2, YAKOBUS, '11:30 15:00 19:00'], [-2, PEGANGSAAN, '15:00 21:00']]],
    ['Sabtu Suci', [[-1, YAKOBUS, '17:00 21:00']]],
    ['Minggu Paskah', usualSunday(0)],
  ] },
  { id: 'natal', name: 'Natal', anchor: (year) => `${year}-12-25`, feasts: [
    ['Malam Natal', [[-1, YAKOBUS, '17:00 20:30'], [-1, PEGANGSAAN, '17:30 21:00']]],
    ['Natal', [[0, YAKOBUS, '08:00 11:00'], [0, PEGANGSAAN, '07:30 10:30']]],
  ] },
];
const FEAST_NAMES = new Set(SEASONS.flatMap((season) => season.feasts.map(([name]) => name)));
/** On these days only the Masses that were added count: the usual ones do not run beside them. */
export const isFeast = (name) => FEAST_NAMES.has(name);
/** Masses that belong together: the same feast in one year. Anything else, such as Jumat Pertama, comes back, so only on the same day. */
export const isSameFeast = (a, b) => a.name === b.name && (a.day === b.day || (isFeast(a.name) && a.day.slice(0, 4) === b.day.slice(0, 4)));

export const bySlot = (a, b) => `${a.day}${a.time}${a.site}`.localeCompare(`${b.day}${b.time}${b.site}`);

/** The next Pekan Suci and the next Natal, the nearest first, each with its feasts and suggested Masses. */
export function nextSeasons(today) {
  const thisYear = Number(today.slice(0, 4));
  return SEASONS.map(({ id, name, anchor, feasts }) => {
    const day = [anchor(thisYear), anchor(thisYear + 1)].find((date) => date >= today);
    const steps = feasts.map(([feast, rows]) => ({
      name: feast,
      slots: rows.flatMap(([offset, site, times]) => times.split(' ').map((time) => ({ day: addDays(day, offset), time, site }))).sort(bySlot),
    }));
    return { id, name, steps, from: steps[0].slots[0].day, to: day };
  }).sort((a, b) => a.to.localeCompare(b.to));
}
