import type { Clock, ClockMode } from './protocol.js'

const DAY = 24 * 60 * 60
/** The longest countdown Seraphim takes, 99:59:59 */
const MAX_COUNTDOWN = 100 * 60 * 60 - 1

/** A moment by the clock of Seraphim's PC */
export interface Now {
	/** Unix seconds */
	unix: number
	/** Seconds since midnight there */
	local: number
}

export function nowAt(unixMs: number, utcOffsetSecs: number): Now {
	const unix = Math.floor(unixMs / 1000)
	return { unix, local: (((unix + utcOffsetSecs) % DAY) + DAY) % DAY }
}

export const TIMER_PHASES = ['none', 'clock', 'ready', 'running', 'warning', 'over', 'paused'] as const
export type TimerPhase = (typeof TIMER_PHASES)[number]

export interface TimerFace {
	phase: TimerPhase
	/** As the screen shows it, with a + in overtime. Empty with no timer */
	text: string
	/** Seconds left (negative in overtime), or a stopwatch's seconds so far. Null for none and the time of day */
	seconds: number | null
}

const two = (n: number): string => String(n).padStart(2, '0')

function spell(secs: number, hours: boolean): string {
	const minutes = Math.floor(secs / 60)
	return hours
		? `${Math.floor(minutes / 60)}:${two(minutes % 60)}:${two(secs % 60)}`
		: `${two(minutes)}:${two(secs % 60)}`
}

/** When a countdown turns orange, seconds before its end: Seraphim's steps, by its length */
function warningSecs(total: number, own: number | null | undefined): number {
	if (own !== null && own !== undefined && own < total) return own
	if (total <= 60) return 30
	if (total <= 120) return 60
	if (total <= 600) return 120
	return 300
}

/** A countdown's length if it started now */
function lengthNow(mode: ClockMode & { kind: 'minutes' | 'until' }, now: Now): number {
	if (mode.kind === 'minutes') return Math.min(MAX_COUNTDOWN, Math.max(0, mode.secs))
	const left = Math.min(mode.minute_of_day, 24 * 60) * 60 - now.local
	return left <= 0 ? left + DAY : left
}

/** What a screen's timer shows at a moment */
export function timerFace(clock: Clock | null, now: Now): TimerFace {
	if (!clock) return { phase: 'none', text: '', seconds: null }

	const mode = clock.mode
	const started = clock.ends_at !== null
	const at = clock.paused_at ?? now.unix

	if (mode.kind === 'clock') {
		return { phase: 'clock', text: spell(Math.floor(now.local / 60), false), seconds: null }
	}
	if (mode.kind === 'stopwatch') {
		const seconds = clock.ends_at === null ? 0 : Math.max(0, at - clock.ends_at)
		const phase = !started ? 'ready' : clock.paused_at !== null ? 'paused' : 'running'
		return { phase, text: spell(seconds, seconds >= 3600), seconds }
	}

	const total = started ? clock.total_secs : lengthNow(mode, now)
	const seconds = clock.ends_at === null ? total : clock.ends_at - at
	const text = (seconds < 0 ? '+' : '') + spell(Math.abs(seconds), total >= 3600 && seconds >= 0)
	let phase: TimerPhase = 'running'
	if (!started) phase = 'ready'
	else if (seconds < 0) phase = 'over'
	else if (clock.paused_at !== null && seconds > 0) phase = 'paused'
	else if (seconds <= warningSecs(total, clock.warn_secs)) phase = 'warning'
	return { phase, text, seconds }
}

/** Whether a timer is started and not paused */
export function isRunning(clock: Clock | null): boolean {
	return clock !== null && clock.ends_at !== null && clock.paused_at === null
}

/**
 * A timer as typed in Seraphim: `15` (minutes), `7m30`, `90s`, `18:30` or `1830` (to that time), `0` (a stopwatch).
 * Null when it isn't one
 */
export function parseTimer(text: string): ClockMode | null {
	const typed = text.trim().toLowerCase()
	const countdown = (secs: number): ClockMode | null =>
		secs > 0 && secs <= MAX_COUNTDOWN ? { kind: 'minutes', secs } : null

	if (typed === '0') return { kind: 'stopwatch' }
	if (/^\d{1,3}$/.test(typed)) return countdown(Number(typed) * 60)

	const seconds = /^(\d{1,5})s$/.exec(typed)
	if (seconds) return countdown(Number(seconds[1]))

	const minutes = /^(\d{1,3})m(?:(\d{1,2})s?)?$/.exec(typed)
	if (minutes) {
		const rest = Number(minutes[2] ?? 0)
		return rest < 60 ? countdown(Number(minutes[1]) * 60 + rest) : null
	}

	const time = /^(\d{1,2}):(\d{2})$/.exec(typed) ?? /^(\d{2})(\d{2})$/.exec(typed)
	if (time) {
		const minuteOfDay = Number(time[1]) * 60 + Number(time[2])
		return Number(time[2]) < 60 && minuteOfDay <= 24 * 60 ? { kind: 'until', minute_of_day: minuteOfDay } : null
	}
	return null
}
