import { test } from 'node:test'
import assert from 'node:assert/strict'
import { FREE_WINDOW_MINUTES, freeMinutes, upcomingFree } from './time.ts'
import type { CalEvent } from '../types.ts'

const ev = (title: string, s: string, e: string, extra: Partial<CalEvent> = {}) =>
  ({ id: title, couple_id: 'c', owner_id: 'a', title, kind: 'busy', starts_at: s, ends_at: e, all_day: false, together: false,
     location: null, notes: null, remind_minutes: null, duty_type: null, duty_code: null, route: null, source: 'manual',
     pickup: false, pickup_minutes: 60, ...extra }) as CalEvent

// Tests run with TZ=Asia/Bangkok (see package.json), so local 08:00 = 01:00Z.
test('free minutes subtract busy time inside 8:00-22:00', () => {
  const day = new Date('2026-12-10T05:00:00Z')
  assert.equal(freeMinutes([], day), FREE_WINDOW_MINUTES)
  assert.equal(freeMinutes([ev('work', '2026-12-10T02:00:00Z', '2026-12-10T10:00:00Z')], day), FREE_WINDOW_MINUTES - 8 * 60)
})

test('leave days count as free, away blocks', () => {
  const day = new Date('2026-12-10T05:00:00Z')
  const leave = ev('AL', '2026-12-09T17:00:00Z', '2026-12-10T16:59:59Z', { all_day: true, duty_type: 'leave' })
  assert.equal(freeMinutes([leave], day), FREE_WINDOW_MINUTES)
  const away = ev('Away', '2026-12-09T12:00:00Z', '2026-12-11T00:00:00Z', { duty_type: 'away' })
  assert.equal(freeMinutes([away], day), 0)
})

test('upcoming windows start from now and skip short gaps', () => {
  const now = new Date('2026-12-10T08:10:00Z') // 15:10 Bangkok
  const busy = ev('gym', '2026-12-10T12:00:00Z', '2026-12-10T13:00:00Z') // 19:00-20:00
  const w = upcomingFree([busy], now, 2)
  assert.equal(w[0].start.toISOString(), '2026-12-10T08:30:00.000Z') // rounded up to 15:30
  assert.equal(w[0].end.toISOString(), '2026-12-10T12:00:00.000Z')
  assert.equal(w[1].start.toISOString(), '2026-12-10T13:00:00.000Z') // 20:00-22:00 is exactly 2h
  assert.equal(w[2].fullDay, true)
})
