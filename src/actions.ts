import type { SomeCompanionActionInputField } from '@companion-module/base'
import type ModuleInstance from './main.js'
import {
	parseTarget,
	type Request,
	type Section,
	type SoundAction,
	type Switch,
	type Target,
	type TimerChange,
} from './protocol.js'
import { defaultScreen, findScreen, SCREEN_REGEX, screenChoices, SECTION_OR_ALL_CHOICES } from './show.js'
import { isRunning, parseTimer } from './timer.js'

/** The longest message Seraphim takes from a device */
const MAX_MESSAGE = 500

type ScreenOption = { screen: string }
type StateOption = { state: Switch }

export type ActionsSchema = {
	panic: { options: StateOption }
	blackout: { options: ScreenOption & StateOption }
	blackout_others: { options: ScreenOption & StateOption }
	timer_set: { options: ScreenOption & { time: string; start: boolean; hold: boolean } }
	timer_clock: { options: ScreenOption & { hold: boolean } }
	timer_run: { options: ScreenOption & { run: 'toggle' | 'start' | 'pause'; hold: boolean } }
	timer_adjust: { options: ScreenOption & { minutes: number } }
	timer_reset: { options: ScreenOption }
	timer_lap: { options: ScreenOption }
	timer_off: { options: ScreenOption }
	message: { options: ScreenOption & { text: string; hold: boolean } }
	live: { options: ScreenOption & { section: Section | 'all'; state: Switch } }
	clear: { options: ScreenOption & { section: Section | 'all' } }
	preview: { options: StateOption }
	sound: { options: { number: number; action: 'toggle' | 'play' | 'stop' | 'back' } }
	sound_loop: { options: { number: number } & StateOption }
	sounds_stop: { options: Record<string, never> }
	music: { options: StateOption }
	music_new: { options: Record<string, never> }
	volume: { options: { percent: number; fade: boolean } }
	volume_adjust: { options: { change: number; fade: boolean } }
	mute: { options: StateOption & { fade: boolean } }
}

function targetOf(screen: string): Target {
	const target = parseTarget(String(screen))
	if (!target) throw new Error(`"${screen}" is not a screen: use a display's number, or V1 for a virtual screen`)
	return target
}

function stateField(on: string, off: string): SomeCompanionActionInputField<'state'> {
	return {
		type: 'dropdown',
		id: 'state',
		label: 'State',
		default: 'toggle',
		choices: [
			{ id: 'toggle', label: 'Toggle' },
			{ id: 'on', label: on },
			{ id: 'off', label: off },
		],
	}
}

const HOLD_FIELD: SomeCompanionActionInputField<'hold'> = {
	type: 'checkbox',
	id: 'hold',
	label: 'Keep it in Preview',
	description: 'While the timer section is in Preview, leave it there instead of putting it Live',
	default: false,
}

const fadeField = (byDefault: boolean): SomeCompanionActionInputField<'fade'> => ({
	type: 'checkbox',
	id: 'fade',
	label: "Fade, over Seraphim's Fade Time",
	default: byDefault,
})

const SOUND_FIELD: SomeCompanionActionInputField<'number'> = {
	type: 'number',
	id: 'number',
	label: 'Soundboard button',
	default: 1,
	min: 1,
	max: 9,
	asInteger: true,
}

export function UpdateActions(self: ModuleInstance): void {
	const send = async (request: Request): Promise<void> => self.request(request)

	const screenField: SomeCompanionActionInputField<'screen'> = {
		type: 'dropdown',
		id: 'screen',
		label: 'Screen',
		choices: screenChoices(self.show),
		default: defaultScreen(self.show),
		allowCustom: true,
		regex: SCREEN_REGEX,
	}
	const timer = async (screen: string, change: TimerChange, hold: boolean): Promise<void> =>
		send({ command: 'timer', target: targetOf(screen), timer: change, hold })

	self.setActionDefinitions({
		panic: {
			name: 'Panic: black out the audience screens',
			description: 'Mutes the sound too. A display has to be marked for the audience in Seraphim',
			options: [stateField('Black', 'Back')],
			callback: async ({ options }) => send({ command: 'panic', state: options.state }),
		},
		blackout: {
			name: 'Blackout: a screen',
			options: [screenField, stateField('Black', 'Back')],
			callback: async ({ options }) =>
				send({ command: 'blackout', target: targetOf(options.screen), state: options.state }),
		},
		blackout_others: {
			name: 'Blackout: every screen but one',
			options: [screenField, stateField('Black', 'Back')],
			callback: async ({ options }) =>
				send({ command: 'blackout_others', target: targetOf(options.screen), state: options.state }),
		},

		timer_set: {
			name: 'Timer: set a countdown or stopwatch',
			options: [
				screenField,
				{
					type: 'textinput',
					id: 'time',
					label: 'Time',
					description: '15 (minutes), 7m30, 90s, 18:30 (until that time) or 0 (a stopwatch)',
					default: '15',
					useVariables: true,
				},
				{ type: 'checkbox', id: 'start', label: 'Start it now', default: true },
				HOLD_FIELD,
			],
			callback: async ({ options }) => {
				const mode = parseTimer(String(options.time))
				if (!mode) throw new Error(`"${options.time}" is not a time: use 15, 7m30, 90s, 18:30 or 0`)

				let change: TimerChange = { do: 'set', mode }
				if (options.start) {
					if (mode.kind === 'minutes') change = { do: 'start', secs: mode.secs }
					else if (mode.kind === 'until') change = { do: 'to', minute_of_day: mode.minute_of_day }
					else change = { do: 'stopwatch' }
				}
				await timer(options.screen, change, options.hold)
			},
		},
		timer_clock: {
			name: 'Timer: show the time of day',
			options: [screenField, HOLD_FIELD],
			callback: async ({ options }) => timer(options.screen, { do: 'clock' }, options.hold),
		},
		timer_run: {
			name: 'Timer: start or pause',
			options: [
				screenField,
				{
					type: 'dropdown',
					id: 'run',
					label: 'Do',
					default: 'toggle',
					choices: [
						{ id: 'toggle', label: 'Start / pause' },
						{ id: 'start', label: 'Start or resume' },
						{ id: 'pause', label: 'Pause' },
					],
				},
				HOLD_FIELD,
			],
			callback: async ({ options }) => {
				// Seraphim only has the one that toggles
				const running = isRunning(findScreen(self.show, options.screen)?.own.clock ?? null)
				if (options.run !== 'toggle' && running === (options.run === 'start')) return
				await timer(options.screen, { do: 'pause' }, options.hold)
			},
		},
		timer_adjust: {
			name: 'Timer: add or take away time',
			options: [
				screenField,
				{
					type: 'number',
					id: 'minutes',
					label: 'Minutes',
					description: 'Negative to take away',
					default: 1,
					min: -600,
					max: 600,
					step: 0.5,
				},
			],
			callback: async ({ options }) =>
				timer(options.screen, { do: 'adjust', secs: Math.round(options.minutes * 60) }, true),
		},
		timer_reset: {
			name: 'Timer: reset',
			options: [screenField],
			callback: async ({ options }) => timer(options.screen, { do: 'reset' }, true),
		},
		timer_lap: {
			name: 'Timer: lap of a stopwatch',
			options: [screenField],
			callback: async ({ options }) => timer(options.screen, { do: 'lap' }, true),
		},
		timer_off: {
			name: 'Timer: take away',
			description: 'The message stays',
			options: [screenField],
			callback: async ({ options }) => timer(options.screen, { do: 'off' }, true),
		},
		message: {
			name: 'Message: show or hide',
			options: [
				screenField,
				{
					type: 'textinput',
					id: 'text',
					label: 'Message',
					description: 'Empty to hide it',
					default: '',
					useVariables: true,
				},
				HOLD_FIELD,
			],
			callback: async ({ options }) => {
				const text = String(options.text)
					.replace(/\p{Cc}+/gu, ' ')
					.trim()
				if ([...text].length > MAX_MESSAGE) throw new Error(`The message is over ${MAX_MESSAGE} characters`)
				await timer(options.screen, { do: 'message', text }, options.hold)
			},
		},

		live: {
			name: 'Live: put a section Live or in Preview',
			options: [
				screenField,
				{ type: 'dropdown', id: 'section', label: 'Section', choices: SECTION_OR_ALL_CHOICES, default: 'all' },
				stateField('Live', 'Preview'),
			],
			callback: async ({ options }) =>
				send({
					command: 'live',
					target: targetOf(options.screen),
					...(options.section !== 'all' && { section: options.section }),
					state: options.state,
				}),
		},
		clear: {
			name: 'Clear: empty a section',
			description: 'A blackout stays',
			options: [
				screenField,
				{ type: 'dropdown', id: 'section', label: 'Section', choices: SECTION_OR_ALL_CHOICES, default: 'all' },
			],
			callback: async ({ options }) =>
				send({
					command: 'clear',
					target: targetOf(options.screen),
					...(options.section !== 'all' && { section: options.section }),
				}),
		},
		preview: {
			name: 'Preview: switch on or off',
			description: 'Switching it off throws away what waits in Preview',
			options: [stateField('On', 'Off')],
			callback: async ({ options }) => send({ command: 'preview', state: options.state }),
		},

		sound: {
			name: 'Sound: play or stop',
			options: [
				SOUND_FIELD,
				{
					type: 'dropdown',
					id: 'action',
					label: 'Do',
					default: 'toggle',
					choices: [
						{ id: 'toggle', label: 'Play / stop' },
						{ id: 'play', label: "Play (a playlist's next)" },
						{ id: 'stop', label: 'Stop' },
						{ id: 'back', label: "A playlist's one before" },
					],
				},
			],
			callback: async ({ options }) => {
				let action: SoundAction
				if (options.action === 'toggle') {
					const playing = self.show?.sounds.find((sound) => sound.number === options.number)?.playing
					action = playing ? 'stop' : 'play'
				} else {
					action = options.action
				}
				await send({ command: 'sound', slot: options.number - 1, action })
			},
		},
		sound_loop: {
			name: 'Sound: loop',
			description: "Seraphim's built-in sounds don't loop",
			options: [SOUND_FIELD, stateField('Loop', "Don't loop")],
			callback: async ({ options }) =>
				send({ command: 'sound', slot: options.number - 1, action: { loop: options.state } }),
		},
		sounds_stop: {
			name: 'Sound: stop all',
			description: 'The waiting music too',
			options: [],
			callback: async () => send({ command: 'sound', action: 'stop' }),
		},
		music: {
			name: 'Waiting music: play or stop',
			options: [stateField('Play', 'Stop')],
			callback: async ({ options }) => send({ command: 'music', state: options.state }),
		},
		music_new: {
			name: 'Waiting music: next piece',
			options: [],
			callback: async () => send({ command: 'music_shuffle' }),
		},
		volume: {
			name: 'Volume: set',
			options: [
				{
					type: 'number',
					id: 'percent',
					label: 'Percent',
					default: 50,
					min: 0,
					max: 100,
					range: true,
					asInteger: true,
					clampValues: true,
				},
				fadeField(true),
			],
			callback: async ({ options }) =>
				send({ command: 'volume', percent: Math.round(options.percent), fade: options.fade }),
		},
		volume_adjust: {
			name: 'Volume: up or down',
			options: [
				{ type: 'number', id: 'change', label: 'Percent', default: 5, min: -100, max: 100, asInteger: true },
				fadeField(false),
			],
			callback: async ({ options }) => {
				const percent = self.show?.volume?.percent
				if (percent === undefined) throw new Error("Seraphim doesn't know the PC's volume")
				await send({
					command: 'volume',
					percent: Math.min(100, Math.max(0, Math.round(percent + options.change))),
					fade: options.fade,
				})
			},
		},
		mute: {
			name: 'Volume: mute',
			options: [stateField('Muted', 'Unmuted'), fadeField(true)],
			callback: async ({ options }) => send({ command: 'mute', state: options.state, fade: options.fade }),
		},
	})
}
