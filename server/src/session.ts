// 24/5 window of the Robinhood equity feeds, from a static calendar.
// A 24/5 session day D runs from 20:00 America/New_York on the day before D to 20:00 on D.
// It is open when D is a weekday (Mon–Fri) and not an NYSE full holiday. 24/7 feeds are never paused.
// The window is a clock only; the feed itself is the price.

/** NYSE full closures (published NYSE holiday calendar). */
export const HOLIDAYS: Record<string, string> = {
  '2026-01-01': "New Year's Day", '2026-01-19': 'Martin Luther King Jr. Day', '2026-02-16': "Washington's Birthday",
  '2026-04-03': 'Good Friday', '2026-05-25': 'Memorial Day', '2026-06-19': 'Juneteenth', '2026-07-03': 'Independence Day (observed)',
  '2026-09-07': 'Labor Day', '2026-11-26': 'Thanksgiving Day', '2026-12-25': 'Christmas Day',
  '2027-01-01': "New Year's Day", '2027-01-18': 'Martin Luther King Jr. Day', '2027-02-15': "Washington's Birthday",
  '2027-03-26': 'Good Friday', '2027-05-31': 'Memorial Day', '2027-06-18': 'Juneteenth (observed)', '2027-07-05': 'Independence Day (observed)',
  '2027-09-06': 'Labor Day', '2027-11-25': 'Thanksgiving Day', '2027-12-24': 'Christmas Day (observed)',
}
export const CALENDAR = { from: '2026-01-01', to: '2027-12-31', source: 'static calendar: NYSE published full holidays; 24/5 window Sun 20:00 – Fri 20:00 America/New_York' }

function nthSunday(y: number, m: number, n: number) {
  const first = new Date(Date.UTC(y, m - 1, 1)).getUTCDay()
  return 1 + ((7 - first) % 7) + (n - 1) * 7
}

/** US daylight saving time on a UTC instant (switch at 07:00 UTC on second Sunday of March / 06:00 UTC on first Sunday of November). */
export function isUsDstAt(ms: number) {
  const d = new Date(ms)
  const y = d.getUTCFullYear()
  const start = Date.UTC(y, 2, nthSunday(y, 3, 2), 7)
  const end = Date.UTC(y, 10, nthSunday(y, 11, 1), 6)
  return ms >= start && ms < end
}

/** New York wall clock of a UTC instant as a fake-UTC Date. */
export function nyClock(ms: number) {
  return new Date(ms - (isUsDstAt(ms) ? 4 : 5) * 3600_000)
}

/** The 24/5 session day (YYYY-MM-DD) an instant belongs to: NY date of (NY time + 4 h). */
export function sessionDay(ms: number) {
  return new Date(nyClock(ms).getTime() + 4 * 3600_000).toISOString().slice(0, 10)
}

/** Is the 24/5 window open at this instant? */
export function open245(ms: number) {
  const day = sessionDay(ms)
  const dow = new Date(`${day}T12:00:00Z`).getUTCDay()
  return dow !== 0 && dow !== 6 && !HOLIDAYS[day]
}

export function pauseReason(ms: number): string | null {
  if (open245(ms)) return null
  const day = sessionDay(ms)
  return HOLIDAYS[day] ? `24/5 window closed (holiday: ${HOLIDAYS[day]})` : '24/5 window closed (weekend)'
}

export function isPaused(hours: string, ms: number) {
  return hours === '24/5' && !open245(ms)
}
