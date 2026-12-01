// Run: npm test. Fixture = duties transcribed from a real December roster screenshot.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { buildRosterEvents, classify, pickYear, type RawDuty } from './roster.ts'

const d = (code: string, route: string, sm: number, sd: number, sw: string, st: string, em: number, ed: number, ew: string, et: string): RawDuty =>
  ({ code, route, start: { month: sm, day: sd, weekday: sw, time: st }, end: { month: em, day: ed, weekday: ew, time: et } })
const same = (code: string, route: string, m: number, day: number, w: string, st: string, et: string) => d(code, route, m, day, w, st, m, day, w, et)

const DECEMBER: RawDuty[] = [
  d('HGH-1', 'BKK-HGH-BKK', 11, 29, 'Su', '15:20', 11, 30, 'Mo', '03:05'),
  same('SBD-1', 'BKKBKK', 12, 1, 'Tu', '08:00', '18:00'),
  same('968_LIFUS CHECK / BASE REALESE / INITIAL ...', '', 12, 2, 'We', '10:10', '21:55'),
  same('AL-1', 'BKKBKK', 12, 3, 'Th', '00:00', '23:59'),
  same('RERRP2LD-1', 'BKKBKK', 12, 4, 'Fr', '00:00', '23:59'),
  same('220_LIFUS48-1', 'BKK-UBP-BKK', 12, 5, 'Sa', '09:40', '14:35'),
  same('CBT B737-8 SEP VIA LMS -1', 'BKKBKK', 12, 6, 'Su', '08:30', '11:30'),
  same('CBT-DG Provision', 'BKKBKK', 12, 6, 'Su', '12:30', '14:30'),
  same('SAW', 'BKKBKK', 12, 7, 'Mo', '09:00', '13:00'),
  same('B737-DOOR-CCD', 'BKKBKK', 12, 8, 'Tu', '14:00', '16:00'),
  same('RERRP36-1', 'BKKBKK', 12, 12, 'Sa', '00:00', '23:59'),
  same('2340-1', 'BKK-KBV-BKK', 12, 13, 'Su', '07:30', '13:05'),
  same('TPE-OKA1-1', 'BKK-TPE-OKA-TPE', 12, 14, 'Mo', '07:35', '19:20'),
  same('TPE-OKA1-2', 'TPE-BKK', 12, 15, 'Tu', '18:20', '23:20'),
  d('TFU-1', 'BKK-TFU-BKK', 12, 16, 'We', '16:20', 12, 17, 'Th', '01:45'),
  d('HRB-1', 'BKK-HRB', 12, 19, 'Sa', '17:50', 12, 20, 'Su', '02:30'),
  same('HRB-2', 'HRB-BKK', 12, 21, 'Mo', '01:30', '09:05'),
  same('334-1', 'BKK-NST-BKK-KBV-BKK', 12, 22, 'Tu', '11:40', '20:55'),
]
const TODAY = new Date('2026-11-29T07:46:00Z')

test('classifies each duty type', () => {
  const types = Object.fromEntries(DECEMBER.map((x) => [x.code, classify(x)]))
  assert.equal(types['HGH-1'], 'flight')
  assert.equal(types['SBD-1'], 'standby')
  assert.equal(types['968_LIFUS CHECK / BASE REALESE / INITIAL ...'], 'flight')
  assert.equal(types['AL-1'], 'leave')
  assert.equal(types['RERRP2LD-1'], 'rest')
  assert.equal(types['RERRP36-1'], 'rest')
  assert.equal(types['220_LIFUS48-1'], 'flight')
  assert.equal(types['CBT B737-8 SEP VIA LMS -1'], 'training')
  assert.equal(types['B737-DOOR-CCD'], 'training')
  assert.equal(types['SAW'], 'training')
  assert.equal(types['TPE-OKA1-2'], 'flight')
  assert.equal(types['334-1'], 'flight')
})

test('year comes from the printed weekday', () => {
  assert.equal(pickYear(11, 29, 'Su', TODAY), 2026)
  assert.equal(pickYear(1, 4, 'Mo', TODAY), 2027) // Jan 4 2027 is a Monday
})

test('Bangkok times convert to UTC and overnight flights end next day', () => {
  const ev = buildRosterEvents(DECEMBER, TODAY)
  const hgh = ev.find((e) => e.duty_code === 'HGH-1')!
  assert.equal(hgh.starts_at, '2026-11-29T08:20:00.000Z')
  assert.equal(hgh.ends_at, '2026-11-29T20:05:00.000Z')
  assert.equal(hgh.title, 'BKK-HGH-BKK')
})

test('times abroad use the local airport time zone', () => {
  const ev = buildRosterEvents(DECEMBER, TODAY)
  const tpe1 = ev.find((e) => e.duty_code === 'TPE-OKA1-1')!
  assert.equal(tpe1.ends_at, '2026-12-14T11:20:00.000Z') // 19:20 Taipei (UTC+8)
  const hrb2 = ev.find((e) => e.duty_code === 'HRB-2')!
  assert.equal(hrb2.starts_at, '2026-12-20T17:30:00.000Z') // 01:30 Harbin (UTC+8)
  assert.equal(hrb2.ends_at, '2026-12-21T02:05:00.000Z') // 09:05 Bangkok (UTC+7)
  assert.equal(hrb2.local_note, 'Roster: 01:30 HRB – 09:05 BKK local')
  assert.equal(ev.find((e) => e.duty_code === 'HGH-1')!.local_note, null)
})

test('layovers become "Away" blocks between legs', () => {
  const away = buildRosterEvents(DECEMBER, TODAY).filter((e) => e.duty_type === 'away')
  assert.deepEqual(away.map((a) => [a.title, a.starts_at, a.ends_at]), [
    ['Away in TPE', '2026-12-14T11:20:00.000Z', '2026-12-15T10:20:00.000Z'],
    ['Away in HRB', '2026-12-19T18:30:00.000Z', '2026-12-20T17:30:00.000Z'],
  ])
})

test('leave and rest are whole Bangkok days', () => {
  const al = buildRosterEvents(DECEMBER, TODAY).find((e) => e.duty_code === 'AL-1')!
  assert.equal(al.all_day, true)
  assert.equal(al.starts_at, '2026-12-02T17:00:00.000Z')
  assert.equal(al.ends_at, '2026-12-03T16:59:59.000Z')
})

test('truncated flight gets a warning, duplicates are dropped', () => {
  const ev = buildRosterEvents([...DECEMBER, DECEMBER[1]], TODAY)
  assert.equal(ev.filter((e) => e.duty_code === 'SBD-1').length, 1)
  const lifus = ev.find((e) => e.duty_code.startsWith('968'))!
  assert.equal(lifus.title, '968')
  assert.match(lifus.warning!, /Route not visible/)
})
