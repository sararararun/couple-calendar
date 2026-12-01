import { test } from 'node:test'
import assert from 'node:assert/strict'
import { hhmm, monthSummary } from './summary.ts'
import { buildRosterEvents } from './roster.ts'
import type { CalEvent } from '../types.ts'
import { DECEMBER } from './roster.fixture.ts'

// Same December roster as roster.test.ts, imported as her events (TZ=Asia/Bangkok).
const events = buildRosterEvents(DECEMBER, new Date('2026-11-29T07:46:00Z')).map((e, i) => ({
  id: String(i), couple_id: 'c', owner_id: 'her', title: e.title, kind: 'busy', starts_at: e.starts_at, ends_at: e.ends_at,
  all_day: e.all_day, together: false, location: null, notes: null, remind_minutes: null, duty_type: e.duty_type,
  duty_code: e.duty_code, route: e.route, source: 'roster', pickup: false, pickup_minutes: 60,
})) as CalEvent[]
const dec = monthSummary(events, 'her', new Date(2026, 11, 1))

test('counts duties that start in December only', () => {
  // HGH-1 starts Nov 29, so it is November's.
  assert.equal(dec.flightList.some((f) => f.title === 'BKK-HGH-BKK'), false)
  assert.equal(dec.flights, 9)
})

test('sectors from routes; a cut-off route makes the total partial', () => {
  // UBP 2 + KBV 2 + TPE-OKA-TPE 3 + TPE-BKK 1 + TFU 2 + HRB 1 + HRB-BKK 1 + NST-BKK-KBV 4 = 16, plus 968 unknown
  assert.equal(dec.sectors, 16)
  assert.equal(dec.sectorsKnown, false)
})

test('standby, training, leave, rest, layovers', () => {
  assert.equal(hhmm(dec.minutes.standby), '10h 00m') // SBD-1 08:00-18:00
  assert.equal(hhmm(dec.minutes.training), '11h 00m') // fixture's 4 training rows: 3+2+4+2
  assert.equal(dec.leaveDays, 1)
  assert.equal(dec.restDays, 2) // RERRP2LD + RERRP36 (Dec 12) in the fixture
  assert.equal(dec.layovers, 2)
})

test('flight duty minutes include overnight and time-zone legs', () => {
  const tfu = dec.flightList.find((f) => f.title === 'BKK-TFU-BKK')!
  assert.equal(hhmm(tfu.minutes), '9h 25m') // 16:20 -> 01:45 next day
  const tpe2 = dec.flightList.find((f) => f.title === 'TPE-BKK')!
  assert.equal(hhmm(tpe2.minutes), '6h 00m') // 18:20 Taipei -> 23:20 Bangkok
  assert.equal(dec.workMinutes, dec.minutes.flight + dec.minutes.standby + dec.minutes.training)
  assert.equal(dec.weeks.reduce((s, w) => s + w.minutes, 0), dec.workMinutes)
})

test('weeks start Monday and are clipped to the month', () => {
  assert.equal(dec.weeks[0].start.getDate(), 1) // Tue Dec 1
  assert.equal(dec.weeks[0].end.getDate(), 6) // Sun Dec 6
  assert.equal(dec.weeks.at(-1)!.end.getDate(), 31)
})
