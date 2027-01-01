// Dates and times in Europe/London, whatever the server's own clock zone is, plus the
// wording the booking messages use (the same as the app's lib/format.ts).

const TZ = 'Europe/London';
const DOW = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const pad = (n: number) => String(n).padStart(2, '0');

const parts = (at: Date) => {
  const f = new Intl.DateTimeFormat('en-GB', { timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23' });
  const o = Object.fromEntries(f.formatToParts(at).map(p => [p.type, p.value]));
  return { y: +o.year, m: +o.month, d: +o.day, h: +o.hour, mi: +o.minute, s: +o.second };
};

/** Today's date in London, 'YYYY-MM-DD'. */
export const londonDate = (at = new Date()) => { const p = parts(at); return `${p.y}-${pad(p.m)}-${pad(p.d)}`; };

/** The instant a London wall-clock date and time happens, in ms. */
export function londonMs(date: string, time: string): number {
  const [y, m, d] = date.split('-').map(Number);
  const [h, mi] = time.split(':').map(Number);
  const guess = Date.UTC(y, m - 1, d, h, mi);
  // London is UTC or UTC+1: correct the guess by the offset at that moment (twice covers the changeover).
  let t = guess;
  for (let i = 0; i < 2; i++) {
    const p = parts(new Date(t));
    const shown = Date.UTC(p.y, p.m - 1, p.d, p.h, p.mi);
    t = guess - (shown - t);
  }
  return t;
}

export const addDays = (date: string, n: number) => {
  const [y, m, d] = date.split('-').map(Number);
  const x = new Date(Date.UTC(y, m - 1, d + n));
  return `${x.getUTCFullYear()}-${pad(x.getUTCMonth() + 1)}-${pad(x.getUTCDate())}`;
};
export const dow = (date: string) => { const [y, m, d] = date.split('-').map(Number); return new Date(Date.UTC(y, m - 1, d)).getUTCDay(); };

export const fmtD = (date: string) => { const [, m, d] = date.split('-').map(Number); return `${DOW[dow(date)]} ${d} ${MON[m - 1]}`; };
export const fmtT = (time: string) => { let [h, m] = time.split(':').map(Number); const ap = h >= 12 ? 'pm' : 'am'; h = h % 12 || 12; return `${h}:${pad(m)}${ap}`; };
/** '14 Mar, 6:30pm' in London time. */
export const fmtTs = (iso: string) => { const p = parts(new Date(iso)); return `${p.d} ${MON[p.m - 1]}, ${fmtT(`${p.h}:${pad(p.mi)}`)}`; };
export const gbp = (pence: number) => '£' + (pence / 100).toFixed(2);
