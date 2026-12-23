import type { SomeCompanionFeedbackInputField } from '@companion-module/base'
import type ModuleInstance from './main.js'
import { hasSection, SECTIONS, type Section } from './protocol.js'
import { defaultScreen, findScreen, SCREEN_REGEX, screenChoices, SECTION_OR_ALL_CHOICES } from './show.js'
import type { TimerPhase } from './timer.js'

const WHITE = 0xffffff
const BLACK = 0x000000
// As Seraphim's own
const RED = 0xda1e28
const ORANGE = 0xff832b
const GREEN = 0x198038

type ScreenOption = { screen: string }
type Bool<TOptions extends Record<string, string | number>> = { type: 'boolean'; options: TOptions }

export type FeedbacksSchema = {
	panic: Bool<Record<string, never>>
	blackout: Bool<ScreenOption>
	live: Bool<ScreenOption & { section: Section | 'all' }>
	waiting: Bool<ScreenOption & { section: Section | 'all' }>
	timer: Bool<ScreenOption & { phase: TimerPhase }>
	preview: Bool<Record<string, never>>
	sound: Bool<{ number: number }>
	music: Bool<Record<string, never>>
	muted: Bool<Record<string, never>>
}

/** The feedbacks that change as time passes, not only when the show does */
export const TIMED_FEEDBACKS = ['timer'] as const

const PHASES: { id: TimerPhase; label: string }[] = [
	{ id: 'running', label: 'Running, with time left' },
	{ id: 'warning', label: 'Near the end (orange)' },
	{ id: 'over', label: 'In overtime (red)' },
	{ id: 'paused', label: 'Paused' },
	{ id: 'ready', label: 'Set, not started' },
	{ id: 'clock', label: 'The time of day' },
	{ id: 'none', label: 'No timer' },
]

export function UpdateFeedbacks(self: ModuleInstance): void {
	const screenField: SomeCompanionFeedbackInputField<'screen'> = {
		type: 'dropdown',
		id: 'screen',
		label: 'Screen',
		choices: screenChoices(self.show),
		default: defaultScreen(self.show),
		allowCustom: true,
		regex: SCREEN_REGEX,
	}
	const sectionField: SomeCompanionFeedbackInputField<'section'> = {
		type: 'dropdown',
		id: 'section',
		label: 'Section',
		choices: [{ id: 'all', label: 'Any' }, ...SECTION_OR_ALL_CHOICES.slice(1)],
		default: 'all',
	}
	const sections = (section: Section | 'all'): readonly Section[] => (section === 'all' ? SECTIONS : [section])
	const red = { bgcolor: RED, color: WHITE }

	self.setFeedbackDefinitions({
		panic: {
			type: 'boolean',
			name: 'Panic is on',
			defaultStyle: red,
			options: [],
			callback: () => self.show?.panic ?? false,
		},
		blackout: {
			type: 'boolean',
			name: 'Screen is blacked out',
			defaultStyle: red,
			options: [screenField],
			callback: ({ options }) => findScreen(self.show, options.screen)?.blackout ?? false,
		},
		live: {
			type: 'boolean',
			name: 'Section is Live',
			description: 'The screen has it on, though a blackout may cover it',
			defaultStyle: red,
			options: [screenField, sectionField],
			callback: ({ options }) => {
				const screen = findScreen(self.show, options.screen)
				return !!screen && sections(options.section).some((section) => hasSection(screen.live, section))
			},
		},
		waiting: {
			type: 'boolean',
			name: 'Section waits in Preview',
			defaultStyle: { bgcolor: GREEN, color: WHITE },
			options: [screenField, sectionField],
			callback: ({ options }) => {
				const screen = findScreen(self.show, options.screen)
				return (
					!!screen &&
					sections(options.section).some((section) => screen.staged[section] && hasSection(screen.own, section))
				)
			},
		},
		timer: {
			type: 'boolean',
			name: 'Timer state',
			description: 'Of the timer the screen shows, not one that waits in Preview',
			defaultStyle: { bgcolor: ORANGE, color: BLACK },
			options: [
				screenField,
				{ type: 'dropdown', id: 'phase', label: 'The timer is', choices: PHASES, default: 'warning' },
			],
			callback: ({ options }) => {
				const screen = findScreen(self.show, options.screen)
				return !!screen?.open && self.timerOf(screen).phase === options.phase
			},
		},
		preview: {
			type: 'boolean',
			name: 'Preview is on',
			defaultStyle: { bgcolor: GREEN, color: WHITE },
			options: [],
			callback: () => self.show?.preview_on ?? false,
		},
		sound: {
			type: 'boolean',
			name: 'Sound is playing',
			defaultStyle: { bgcolor: GREEN, color: WHITE },
			options: [
				{
					type: 'number',
					id: 'number',
					label: 'Soundboard button',
					default: 1,
					min: 1,
					max: 9,
					asInteger: true,
				},
			],
			callback: ({ options }) => self.show?.sounds.find((sound) => sound.number === options.number)?.playing ?? false,
		},
		music: {
			type: 'boolean',
			name: 'Waiting music is playing',
			defaultStyle: { bgcolor: GREEN, color: WHITE },
			options: [],
			callback: () => self.show?.music ?? false,
		},
		muted: {
			type: 'boolean',
			name: 'Sound is muted',
			defaultStyle: red,
			options: [],
			callback: () => self.show?.volume?.muted ?? false,
		},
	})
}
