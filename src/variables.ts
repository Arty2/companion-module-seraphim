import type { CompanionVariableDefinitions, CompanionVariableValue } from '@companion-module/base'
import type { ScreenState, ShowState } from './protocol.js'
import type { TimerFace } from './timer.js'

/** `screen_<number>_…` for each screen (`screen_v1_…` for a virtual one), and those of the whole show */
export type VariablesSchema = Record<string, CompanionVariableValue | undefined>

const prefixOf = (screen: ScreenState): string => `screen_${screen.key.toLowerCase()}`

export function variableDefinitions(show: ShowState | null): CompanionVariableDefinitions<VariablesSchema> {
	const definitions: CompanionVariableDefinitions<VariablesSchema> = {
		panic: { name: 'Panic is on' },
		preview: { name: 'Preview is on' },
		music: { name: 'Waiting music is playing' },
		volume: { name: "The PC's volume, percent" },
		muted: { name: 'Sound is muted' },
	}
	for (const screen of show?.screens ?? []) {
		const id = prefixOf(screen)
		const name = `Screen ${screen.key}`
		definitions[`${id}_name`] = { name: `${name}: name` }
		definitions[`${id}_blackout`] = { name: `${name}: is blacked out` }
		definitions[`${id}_message`] = { name: `${name}: message` }
		definitions[`${id}_timer`] = { name: `${name}: timer, as shown` }
		definitions[`${id}_timer_seconds`] = { name: `${name}: timer, seconds left (negative in overtime) or counted` }
		definitions[`${id}_timer_state`] = {
			name: `${name}: timer state (none, clock, ready, running, warning, over or paused)`,
		}
	}
	return definitions
}

export function variableValues(show: ShowState | null, timerOf: (screen: ScreenState) => TimerFace): VariablesSchema {
	const values: VariablesSchema = {
		panic: show?.panic,
		preview: show?.preview_on,
		music: show?.music,
		volume: show?.volume?.percent,
		muted: show?.volume?.muted,
	}
	for (const screen of show?.screens ?? []) {
		const id = prefixOf(screen)
		values[`${id}_name`] = screen.name
		// Seraphim tells nothing else of a screen that isn't open to devices
		const timer = screen.open ? timerOf(screen) : null
		values[`${id}_blackout`] = screen.open ? screen.blackout : undefined
		values[`${id}_message`] = screen.open ? screen.live.message : undefined
		values[`${id}_timer`] = timer?.text
		values[`${id}_timer_seconds`] = timer?.seconds ?? undefined
		values[`${id}_timer_state`] = timer?.phase
	}
	return values
}
