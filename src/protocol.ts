/**
 * What Seraphim's Devices server sends and takes, as far as this module uses it.
 *
 * It mirrors `seraphim-core`'s `remote/state.rs` (the state) and `control.rs` (the requests).
 */

/** The version of the request format, and of the state */
export const PROTOCOL_VERSION = 1

export const DEFAULT_PORT = 7420

export const SECTIONS = ['timer', 'media', 'mask', 'pattern'] as const
export type Section = (typeof SECTIONS)[number]

export type Switch = 'on' | 'off' | 'toggle'

export type ClockMode =
	| { kind: 'clock' }
	| { kind: 'minutes'; secs: number }
	| { kind: 'until'; minute_of_day: number }
	| { kind: 'stopwatch' }

export interface Clock {
	mode: ClockMode
	/** Unix seconds it reaches zero at; for a stopwatch, when it was started. Null before Start */
	ends_at: number | null
	total_secs: number
	paused_at: number | null
	/** Seconds before zero it turns orange, when set in Seraphim's settings */
	warn_secs?: number | null
}

export interface Layers {
	clock: Clock | null
	message: string
	media: object | null
	mask: object | null
	pattern: string | null
}

export interface ScreenState {
	/** The display's number, or `V1` for a virtual screen */
	key: string
	name: string
	audience: boolean
	/** Whether devices may use it. Nothing is told about one they may not */
	open: boolean
	blackout: boolean
	/** What the screen shows */
	live: Layers
	/** Which sections are in Preview */
	staged: Record<Section, boolean>
	/** What the sections hold, including what waits in Preview */
	own: Layers
}

export interface SoundButton {
	/** From 1 */
	number: number
	filled: boolean
	playing: boolean
	looping: boolean
}

export interface ShowState {
	version: number
	utc_offset_secs: number
	preview_on: boolean
	panic: boolean
	screens: ScreenState[]
	sounds: SoundButton[]
	music: boolean
	volume: { percent: number; muted: boolean } | null
}

export interface StateEvent {
	me: { name: string; role: 'watch' | 'control' }
	show: ShowState
}

export type Target = { number: number } | { id: string }

export type TimerChange =
	| { do: 'start'; secs: number }
	| { do: 'to'; minute_of_day: number }
	| { do: 'clock' | 'stopwatch' | 'pause' | 'reset' | 'lap' | 'off' }
	| { do: 'set'; mode: ClockMode }
	| { do: 'adjust'; secs: number }
	| { do: 'message'; text: string }

export type SoundAction = 'play' | 'back' | 'stop' | { loop: Switch }

export type Request =
	| { command: 'panic' | 'preview' | 'music'; state: Switch }
	| { command: 'blackout' | 'blackout_others'; target: Target; state: Switch }
	/** `hold` leaves the section where it is, in Preview or Live. Without it the timer goes Live */
	| { command: 'timer'; target: Target; timer: TimerChange; hold: boolean }
	/** Every section, when none is named */
	| { command: 'live'; target: Target; section?: Section; state: Switch }
	| { command: 'clear'; target: Target; section?: Section }
	/** Every sound, when no slot (from 0) is named */
	| { command: 'sound'; slot?: number; action: SoundAction }
	| { command: 'music_shuffle' }
	| { command: 'volume'; percent: number; fade: boolean }
	| { command: 'mute'; state: Switch; fade: boolean }

/** The target for a screen's key, or null when it isn't one */
export function parseTarget(key: string): Target | null {
	const text = key.trim().toUpperCase()
	if (/^\d{1,3}$/.test(text)) return { number: Number(text) }
	if (/^V\d{1,3}$/.test(text)) return { id: text }
	return null
}

/** Whether a section has anything in it */
export function hasSection(layers: Layers, section: Section): boolean {
	switch (section) {
		case 'timer':
			return layers.clock !== null || layers.message !== ''
		case 'media':
			return layers.media !== null
		case 'mask':
			return layers.mask !== null
		case 'pattern':
			return layers.pattern !== null
	}
}
