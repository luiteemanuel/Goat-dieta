/**
 * Local calendar date utilities (avoids UTC offset bugs such as day rolling over at 21:00 in UTC-3).
 */

function pad2(value) {
  return String(value).padStart(2, '0');
}

/**
 * Formats a Date object as local YYYY-MM-DD.
 * @param {Date} [date=new Date()]
 * @returns {string}
 */
export function getLocalDateKey(date = new Date()) {
  const d = date instanceof Date ? date : new Date(date);
  if (Number.isNaN(d.getTime())) {
    const now = new Date();
    return `${now.getFullYear()}-${pad2(now.getMonth() + 1)}-${pad2(now.getDate())}`;
  }
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
}

/**
 * Parses a YYYY-MM-DD string into a local Date anchored at 12:00:00 to avoid DST boundary shifts.
 * @param {string} dateKey
 * @returns {Date}
 */
export function parseDateKey(dateKey) {
  if (typeof dateKey !== 'string') return new Date();
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dateKey.trim());
  if (!match) return new Date(dateKey);
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  return new Date(year, month - 1, day, 12, 0, 0, 0);
}

/**
 * Shifts a YYYY-MM-DD date key by deltaDays.
 * @param {string} dateKey
 * @param {number} deltaDays
 * @returns {string}
 */
export function shiftDateKey(dateKey, deltaDays) {
  const d = parseDateKey(dateKey);
  d.setDate(d.getDate() + Number(deltaDays || 0));
  return getLocalDateKey(d);
}

/**
 * Returns the 7 YYYY-MM-DD keys (Monday through Sunday) for the week containing referenceDateKey.
 * @param {string} [referenceDateKey=getLocalDateKey()]
 * @returns {string[]}
 */
export function getWeekDateKeys(referenceDateKey = getLocalDateKey()) {
  const ref = parseDateKey(referenceDateKey);
  const dayOfWeek = ref.getDay(); // 0 = Sun, 1 = Mon, ... 6 = Sat
  const diffToMonday = dayOfWeek === 0 ? -6 : 1 - dayOfWeek;
  const mondayKey = shiftDateKey(getLocalDateKey(ref), diffToMonday);
  return Array.from({ length: 7 }, (_, idx) => shiftDateKey(mondayKey, idx));
}

/**
 * Returns the last N YYYY-MM-DD keys ending on endDateKey (inclusive).
 * @param {number} n
 * @param {string} [endDateKey=getLocalDateKey()]
 * @returns {string[]}
 */
export function getLastNDaysKeys(n, endDateKey = getLocalDateKey()) {
  const count = Math.max(0, Math.floor(Number(n) || 0));
  if (count === 0) return [];
  const startKey = shiftDateKey(endDateKey, -(count - 1));
  return Array.from({ length: count }, (_, idx) => shiftDateKey(startKey, idx));
}

/**
 * Formats a YYYY-MM-DD key in pt-BR as "Hoje, DD/MM", "Ontem, DD/MM", or "seg., DD/MM".
 * @param {string} dateKey
 * @param {string} [todayKey=getLocalDateKey()]
 * @returns {string}
 */
export function formatDatePtBr(dateKey, todayKey = getLocalDateKey()) {
  const d = parseDateKey(dateKey);
  const ddmm = `${pad2(d.getDate())}/${pad2(d.getMonth() + 1)}`;
  if (dateKey === todayKey) return `Hoje, ${ddmm}`;
  if (dateKey === shiftDateKey(todayKey, -1)) return `Ontem, ${ddmm}`;
  const weekday = d.toLocaleDateString('pt-BR', { weekday: 'short' }).replace(/\.$/, '');
  return `${weekday}., ${ddmm}`;
}
