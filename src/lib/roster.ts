// Turns duties transcribed from a crew-app roster screenshot into calendar events.
// The AI only copies text; everything here is deterministic so it can be tested.

export interface RawDate {
  month: number // 1-12
  day: number
  weekday: string // "Mo".."Su" as printed; used to work out the year
  time: string // "HH:MM", local time at the airport
}

export interface RawDuty {
  code: string // text before the colon, e.g. "HGH-1", "SBD-1", "CRM"
  route: string // text after the colon, e.g. "BKK-HGH-BKK", "BKKBKK"
  start: RawDate
  end: RawDate
}

export type DutyType = 'flight' | 'standby' | 'training' | 'away' | 'leave' | 'rest' | 'office'

export interface RosterEvent {
  key: string
  duty_type: DutyType
  duty_code: string
  route: string | null
  title: string
  starts_at: string // ISO UTC
  ends_at: string
  all_day: boolean
  include: boolean
  warning: string | null
  /** For duties abroad: the local times as printed in the roster. */
  local_note: string | null
}

export const DUTY_ICON: Record<DutyType, string> = {
  flight: '✈',
  standby: '⏱',
  training: '📘',
  away: '🏨',
  leave: '🌴',
  rest: '🌴',
  office: '💻',
}

export const DUTY_LABEL: Record<DutyType, string> = {
  flight: 'Flight',
  standby: 'Standby',
  training: 'Training',
  away: 'Away',
  leave: 'Leave',
  rest: 'Rest',
  office: 'Work',
}

/** Leave and rest days are shown but count as free time together. */
export const FREE_DUTIES: DutyType[] = ['leave', 'rest']

const HOME_TZ = 'Asia/Bangkok'

// Airport -> IANA time zone. Unknown airports fall back to Bangkok time with a warning.
const ZONES: Record<string, string[]> = {
  'Asia/Bangkok': ['BKK', 'DMK', 'CNX', 'CEI', 'HKT', 'KBV', 'USM', 'UTH', 'UBP', 'KKC', 'NST', 'HDY', 'URT', 'TST', 'NAW', 'NNT', 'PHS', 'LPT', 'UTP', 'BFV', 'KOP', 'SNO', 'ROI', 'TDX', 'HHQ', 'NAK', 'PRH', 'MAQ', 'LOE', 'CJM'],
  'Asia/Shanghai': ['HGH', 'HRB', 'PEK', 'PKX', 'PVG', 'SHA', 'CAN', 'SZX', 'CTU', 'TFU', 'CKG', 'KMG', 'XIY', 'WUH', 'NKG', 'CSX', 'TSN', 'DLC', 'SHE', 'CGO', 'TAO', 'XMN', 'FOC', 'NNG', 'HAK', 'SYX', 'KWE', 'JJN', 'CGQ', 'TNA', 'NGB', 'WNZ', 'KWL', 'LHW', 'TYN', 'HFE', 'KHN', 'URC', 'JHG', 'LJG', 'SJW', 'YNT', 'WUX', 'CZX'],
  'Asia/Hong_Kong': ['HKG'],
  'Asia/Macau': ['MFM'],
  'Asia/Taipei': ['TPE', 'TSA', 'KHH', 'RMQ', 'TNN'],
  'Asia/Tokyo': ['OKA', 'NRT', 'HND', 'KIX', 'ITM', 'NGO', 'FUK', 'CTS', 'SDJ', 'HIJ', 'KOJ', 'KMJ', 'OIT'],
  'Asia/Seoul': ['ICN', 'GMP', 'PUS', 'CJU', 'TAE', 'MWX'],
  'Asia/Ho_Chi_Minh': ['SGN', 'HAN', 'DAD', 'CXR', 'PQC', 'HPH', 'VCA', 'DLI', 'HUI', 'VII'],
  'Asia/Phnom_Penh': ['PNH', 'REP', 'KTI', 'KOS'],
  'Asia/Vientiane': ['VTE', 'LPQ', 'PKZ'],
  'Asia/Yangon': ['RGN', 'MDL', 'NYT'],
  'Asia/Kuala_Lumpur': ['KUL', 'PEN', 'LGK', 'BKI', 'KCH', 'JHB'],
  'Asia/Singapore': ['SIN'],
  'Asia/Jakarta': ['CGK', 'SUB', 'KNO'],
  'Asia/Makassar': ['DPS', 'UPG', 'LOP'],
  'Asia/Manila': ['MNL', 'CEB', 'CRK'],
  'Asia/Kolkata': ['DEL', 'BOM', 'CCU', 'BLR', 'MAA', 'HYD', 'GAY', 'VNS', 'AMD', 'COK', 'GOI', 'PNQ', 'JAI', 'LKO', 'IXB', 'BBI', 'GOX'],
  'Asia/Kathmandu': ['KTM'],
  'Asia/Dhaka': ['DAC', 'CGP'],
  'Asia/Colombo': ['CMB'],
  'Indian/Maldives': ['MLE'],
  'Asia/Thimphu': ['PBH'],
}
const AIRPORT_TZ: Record<string, string> = Object.fromEntries(
  Object.entries(ZONES).flatMap(([tz, codes]) => codes.map((c) => [c, tz])),
)

const WEEKDAYS = ['SU', 'MO', 'TU', 'WE', 'TH', 'FR', 'SA']

/** Airports in a route. "BKK-HGH-BKK" -> [BKK, HGH, BKK]; "BKKBKK" -> [BKK, BKK]. */
export function airports(route: string) {
  const r = route.toUpperCase().replace(/[^A-Z-]/g, '')
  if (r.includes('-')) return r.split('-').filter((a) => a.length === 3)
  return r.match(/[A-Z]{3}/g) ?? []
}

export function classify(d: RawDuty): DutyType {
  const code = d.code.toUpperCase().trim()
  const allDay = d.start.time === '00:00' && d.end.time === '23:59'
  if (/^(AL|LV|LEAVE|VAC|SL|ML)\b/.test(code)) return 'leave'
  if (/^(RERR|REST|RST|OFF|DO\b|RDO)/.test(code)) return 'rest'
  if (/^(SBD|SBY|SB\b|STBY|HSB|ASB|RSV)/.test(code)) return 'standby'
  const aps = airports(d.route)
  const flies = d.route.includes('-') && aps.length >= 2 && aps.some((a) => a !== aps[0])
  if (flies) return 'flight'
  // Flight number first (e.g. "968_LIFUS CHECK ..." whose route is cut off on screen).
  if (/^\d{2,4}(?=[_\-\s]|$)/.test(code) || /LIFUS/.test(code)) return 'flight'
  if (allDay) return 'rest'
  return 'training'
}

/** Year for a printed day: the one where the weekday matches, closest to `today`. */
export function pickYear(month: number, day: number, weekday: string, today: Date) {
  const want = WEEKDAYS.indexOf(weekday.slice(0, 2).toUpperCase())
  const base = today.getFullYear()
  const candidates = [base - 1, base, base + 1].filter(
    (y) => want < 0 || new Date(Date.UTC(y, month - 1, day)).getUTCDay() === want,
  )
  const list = candidates.length ? candidates : [base]
  return list.sort(
    (a, b) =>
      Math.abs(Date.UTC(a, month - 1, day) - today.getTime()) -
      Math.abs(Date.UTC(b, month - 1, day) - today.getTime()),
  )[0]
}

/** Offset in minutes of `tz` from UTC at the given instant. */
function tzOffset(utcMs: number, tz: string) {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat('en-US', {
      timeZone: tz, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit',
      hour: '2-digit', minute: '2-digit', second: '2-digit',
    }).formatToParts(new Date(utcMs)).map((p) => [p.type, p.value]),
  )
  const asUtc = Date.UTC(+parts.year, +parts.month - 1, +parts.day, +parts.hour, +parts.minute, +parts.second)
  return (asUtc - utcMs) / 60000
}

/** Wall-clock time in `tz` -> UTC Date. */
export function zonedToUtc(y: number, m: number, d: number, time: string, tz: string) {
  const [hh, mm] = time.split(':').map(Number)
  const guess = Date.UTC(y, m - 1, d, hh, mm)
  const first = guess - tzOffset(guess, tz) * 60000
  return new Date(guess - tzOffset(first, tz) * 60000)
}

function tzFor(code: string | undefined) {
  return (code && AIRPORT_TZ[code]) || null
}

export function buildRosterEvents(raw: RawDuty[], today = new Date(), homeBase = 'BKK'): RosterEvent[] {
  // Drop duplicates from overlapping screenshots.
  const seen = new Set<string>()
  const duties = raw.filter((d) => {
    const k = `${d.code}|${d.start.month}-${d.start.day} ${d.start.time}`
    if (seen.has(k)) return false
    seen.add(k)
    return true
  })

  const out: RosterEvent[] = duties.map((d) => {
    const type = classify(d)
    const aps = airports(d.route)
    const warnings: string[] = []
    const startTz = type === 'flight' ? tzFor(aps[0]) : HOME_TZ
    const endTz = type === 'flight' ? tzFor(aps[aps.length - 1]) : HOME_TZ
    if (type === 'flight' && aps.length < 2) warnings.push('Route not visible in the screenshot; times read as Bangkok time')
    else if (!startTz || !endTz) warnings.push(`Unknown airport time zone in ${d.route}; used Bangkok time`)
    const sy = pickYear(d.start.month, d.start.day, d.start.weekday, today)
    const ey = pickYear(d.end.month, d.end.day, d.end.weekday, today)
    const allDay = type === 'leave' || type === 'rest'
    let start = zonedToUtc(sy, d.start.month, d.start.day, allDay ? '00:00' : d.start.time, startTz ?? HOME_TZ)
    let end = zonedToUtc(ey, d.end.month, d.end.day, allDay ? '23:59' : d.end.time, endTz ?? HOME_TZ)
    if (end < start) {
      end = new Date(end.getTime() + 86400e3)
      warnings.push('End was before start; moved to next day')
    }
    if (allDay) {
      start = zonedToUtc(sy, d.start.month, d.start.day, '00:00', HOME_TZ)
      end = new Date(zonedToUtc(ey, d.end.month, d.end.day, '23:59', HOME_TZ).getTime() + 59e3)
    }
    const route = d.route.includes('-') ? d.route.toUpperCase() : null
    const title =
      type === 'flight' ? route ?? d.code.split(/[_ ]/)[0]
        : type === 'standby' ? 'Standby'
        : type === 'leave' ? 'Annual leave'
        : type === 'rest' ? 'Rest day'
        : d.code.replace(/-1$/, '')
    return {
      key: `${d.code}|${start.toISOString()}`,
      duty_type: type,
      duty_code: d.code,
      route,
      title,
      starts_at: start.toISOString(),
      ends_at: end.toISOString(),
      all_day: allDay,
      include: true,
      warning: warnings.join('. ') || null,
      local_note:
        !allDay && ((startTz && startTz !== HOME_TZ) || (endTz && endTz !== HOME_TZ))
          ? `Roster: ${d.start.time} ${aps[0]} – ${d.end.time} ${aps[aps.length - 1]} local`
          : null,
    }
  })

  out.sort((a, b) => a.starts_at.localeCompare(b.starts_at))

  // Layovers: a flight that ends away from base keeps her away until the next duty.
  const withAway: RosterEvent[] = []
  out.forEach((ev, i) => {
    withAway.push(ev)
    if (ev.duty_type !== 'flight' || !ev.route) return
    const aps = airports(ev.route)
    const last = aps[aps.length - 1]
    if (!last || last === homeBase) return
    const next = out.slice(i + 1).find((n) => n.duty_type === 'flight')
    const nextFrom = next?.route ? airports(next.route)[0] : undefined
    if (!next || nextFrom !== last || next.starts_at <= ev.ends_at) return
    withAway.push({
      key: `away|${last}|${ev.ends_at}`,
      duty_type: 'away',
      duty_code: `${ev.duty_code} layover`,
      route: null,
      title: `Away in ${last}`,
      starts_at: ev.ends_at,
      ends_at: next.starts_at,
      all_day: false,
      include: true,
      warning: null,
      local_note: null,
    })
  })
  return withAway
}

/** Date range (UTC ISO) covered by the import, used to replace an earlier import of the same period. */
export function rosterRange(events: RosterEvent[]) {
  if (!events.length) return null
  const starts = events.map((e) => e.starts_at).sort()
  const ends = events.map((e) => e.ends_at).sort()
  return { from: starts[0], to: ends[ends.length - 1] }
}
