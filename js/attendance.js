// Pure rules about attendance rows.
export const LIMITS = { openHours: 2, shortMinutes: 1 };

export function minutesOf(record) {
  const start = Date.parse(record?.punch_in);
  const end = Date.parse(record?.punch_out);
  return Number.isNaN(start) || Number.isNaN(end) ? null : (end - start) / 60000;
}

/** Signed in and out within a minute: a mistaken tap, so it never counts. */
export const isMistake = (record, limits = LIMITS) => {
  const minutes = minutesOf(record);
  return minutes !== null && minutes < limits.shortMinutes;
};

export const isOpen = (record) => !!record && !record.punch_out;
export const isDone = (record, limits = LIMITS) => !!record?.punch_out && !isMistake(record, limits);
export const isOverdue = (record, limits = LIMITS) =>
  isOpen(record) && Date.now() - Date.parse(record.punch_in) >= limits.openHours * 3600000;

// Goals follow the real rhythm of about two duties a month: 6 is one quarter, 24 is one year.
// A star is never taken away and there is no streak to break: a sick week must not cost a child anything.
export const GOALS = [[3, 'Misdinar Semangat'], [6, 'Misdinar Rajin'], [12, 'Misdinar Setia'], [24, 'Misdinar Teladan'], [48, 'Misdinar Andalan']];
export const nextGoal = (points) => GOALS.find(([goal]) => goal > points) || null;
export const titleOf = (points) => GOALS.filter(([goal]) => goal <= points).at(-1)?.[1] || '';
