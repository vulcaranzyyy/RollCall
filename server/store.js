// Keeps the parish data in SQLite. The rules (js/actions.js) work on one object in memory; this file stores the parts that changed.
// Attendance is one row per day and stars one row per child, so waking up reads hundreds of rows and not tens of thousands.
const LISTS = {
  users: (row) => row.id,
  attendance: (row) => row.day,
  claims: (row) => row.participant_id,
  thanks: (row) => row.participant_id,
  specials: (row) => row.id,
  terms: (row) => row.from,
  staff: (row) => row.id,
  requests: (row) => row.id,
  plans: (row) => row.key,
};
const VALUES = { overrides: {}, duty: {}, absences: {}, groups_since: '' };

export const SCHEMA = [
  'CREATE TABLE IF NOT EXISTS parts (kind TEXT NOT NULL, key TEXT NOT NULL, data TEXT NOT NULL, UNIQUE (kind, key))',
  'CREATE TABLE IF NOT EXISTS sessions (hash TEXT PRIMARY KEY, user_id TEXT NOT NULL, expires INTEGER NOT NULL)',
  'CREATE INDEX IF NOT EXISTS sessions_user ON sessions (user_id)',
  'CREATE TABLE IF NOT EXISTS tries (key TEXT PRIMARY KEY, count INTEGER NOT NULL, until INTEGER NOT NULL)',
  'CREATE TABLE IF NOT EXISTS photos (user_id TEXT PRIMARY KEY, version TEXT NOT NULL, data BLOB NOT NULL)',
  'CREATE TABLE IF NOT EXISTS secrets (name TEXT PRIMARY KEY, value TEXT NOT NULL)',
];

export function loadData(sql) {
  const empty = { ...VALUES, ...Object.fromEntries(Object.keys(LISTS).map((kind) => [kind, []])) };
  return sql('SELECT kind, data FROM parts ORDER BY rowid').reduce((db, { kind, data }) => {
    const value = JSON.parse(data);
    if (LISTS[kind]) db[kind].push(...value);
    else db[kind] = value;
    return db;
  }, empty);
}

function groupRows(rows, keyOf) {
  const groups = new Map();
  for (const row of rows) {
    const key = keyOf(row);
    if (groups.has(key)) groups.get(key).push(row);
    else groups.set(key, [row]);
  }
  return groups;
}
const isSame = (a, b) => !!a && a.length === b.length && a.every((row, i) => row === b[i]);

/** The parts that differ, as [kind, key, rows]; rows is null for a part that is gone. Unchanged rows are the same object, so this is quick. */
export function changedParts(before, after) {
  const lists = Object.entries(LISTS).filter(([kind]) => before[kind] !== after[kind]).flatMap(([kind, keyOf]) => {
    const old = groupRows(before[kind], keyOf);
    const now = groupRows(after[kind], keyOf);
    return [
      ...[...now].filter(([key, rows]) => !isSame(old.get(key), rows)).map(([key, rows]) => [kind, key, rows]),
      ...[...old.keys()].filter((key) => !now.has(key)).map((key) => [kind, key, null]),
    ];
  });
  const values = Object.keys(VALUES).filter((kind) => before[kind] !== after[kind]).map((kind) => [kind, '', after[kind]]);
  return [...lists, ...values];
}

export function storeParts(sql, parts) {
  for (const [kind, key, value] of parts) {
    if (value === null) sql('DELETE FROM parts WHERE kind = ? AND key = ?', kind, key);
    else sql('INSERT INTO parts (kind, key, data) VALUES (?, ?, ?) ON CONFLICT (kind, key) DO UPDATE SET data = excluded.data', kind, key, JSON.stringify(value));
  }
}
