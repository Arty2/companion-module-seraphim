import { describe, expect, test } from 'vitest'
import type { Clock, ClockMode } from '../src/protocol.js'
import { nowAt, parseTimer, timerFace } from '../src/timer.js'

const NOON = { unix: 1_000_000, local: 12 * 3600 }

function clock(mode: ClockMode, rest: Partial<Clock> = {}): Clock {
	return { mode, ends_at: null, total_secs: 0, paused_at: null, ...rest }
}

/** A countdown with this much left */
function countdown(total: number, left: number, rest: Partial<Clock> = {}): Clock {
	return clock({ kind: 'minutes', secs: total }, { total_secs: total, ends_at: NOON.unix + left, ...rest })
}

describe('timerFace', () => {
	test.each([
		['no timer', null, 'none', '', null],
		['the time of day', clock({ kind: 'clock' }), 'clock', '12:00', null],
		['set, not started', clock({ kind: 'minutes', secs: 900 }), 'ready', '15:00', 900],
		['until a time, not started', clock({ kind: 'until', minute_of_day: 750 }), 'ready', '30:00', 1800],
		['until a time tomorrow', clock({ kind: 'until', minute_of_day: 690 }), 'ready', '23:30:00', 84600],
		['running', countdown(900, 600), 'running', '10:00', 600],
		['an hour or more long', countdown(3600, 600), 'running', '0:10:00', 600],
		['near the end', countdown(900, 300), 'warning', '05:00', 300],
		["Seraphim's own warning time", countdown(900, 300, { warn_secs: 60 }), 'running', '05:00', 300],
		['at zero', countdown(900, 0), 'warning', '00:00', 0],
		['in overtime', countdown(900, -65), 'over', '+01:05', -65],
		['paused', countdown(900, 500, { paused_at: NOON.unix - 100 }), 'paused', '10:00', 600],
		['a stopwatch, not started', clock({ kind: 'stopwatch' }), 'ready', '00:00', 0],
		['a stopwatch', clock({ kind: 'stopwatch' }, { ends_at: NOON.unix - 75 }), 'running', '01:15', 75],
	])('%s', (_, timer, phase, text, seconds) => {
		expect(timerFace(timer, NOON)).toEqual({ phase, text, seconds })
	})
})

test('nowAt gives the time of day on the PC, west of Greenwich too', () => {
	expect(nowAt(3600_000 + 999, 7200)).toEqual({ unix: 3600, local: 3 * 3600 })
	expect(nowAt(3600_000, -7200)).toEqual({ unix: 3600, local: 23 * 3600 })
})

test.each<[string, ClockMode | null]>([
	['15', { kind: 'minutes', secs: 900 }],
	[' 7m30 ', { kind: 'minutes', secs: 450 }],
	['7M30S', { kind: 'minutes', secs: 450 }],
	['90s', { kind: 'minutes', secs: 90 }],
	['18:30', { kind: 'until', minute_of_day: 1110 }],
	['1830', { kind: 'until', minute_of_day: 1110 }],
	['24:00', { kind: 'until', minute_of_day: 1440 }],
	['0', { kind: 'stopwatch' }],
	['', null],
	['7m75', null],
	['25:00', null],
	['12:60', null],
	['soon', null],
])('parseTimer(%j)', (text, mode) => {
	expect(parseTimer(text)).toEqual(mode)
})
