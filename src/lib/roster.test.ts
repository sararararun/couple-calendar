// Run: npm test. Fixture = duties transcribed from a real December roster screenshot.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { buildRosterEvents, classify, pickYear } from './roster.ts'
import { DECEMBER } from './roster.fixture.ts'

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
