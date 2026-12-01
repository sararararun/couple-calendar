// Duties transcribed from a real December roster screenshot (shared by tests).
import type { RawDuty } from './roster.ts'

const d = (code: string, route: string, sm: number, sd: number, sw: string, st: string, em: number, ed: number, ew: string, et: string): RawDuty =>
  ({ code, route, start: { month: sm, day: sd, weekday: sw, time: st }, end: { month: em, day: ed, weekday: ew, time: et } })
const same = (code: string, route: string, m: number, day: number, w: string, st: string, et: string) => d(code, route, m, day, w, st, m, day, w, et)

export const DECEMBER: RawDuty[] = [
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
