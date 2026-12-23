import type { DropdownChoice } from '@companion-module/base'
import { parseTarget, SECTIONS, type ScreenState, type Section, type ShowState, type Switch } from './protocol.js'

export const SCREEN_REGEX = '/^[Vv]?\\d{1,3}$/'

export const SECTION_LABELS: Record<Section, string> = {
	timer: 'Timer and message',
	media: 'Media',
	mask: 'Mask',
	pattern: 'Pattern',
}
export const SECTION_CHOICES: DropdownChoice<Section>[] = SECTIONS.map((id) => ({ id, label: SECTION_LABELS[id] }))
export const SECTION_OR_ALL_CHOICES: DropdownChoice<Section | 'all'>[] = [
	{ id: 'all', label: 'Everything' },
	...SECTION_CHOICES,
]

/** The screens to choose from. Some to begin with, so that buttons can be made before it first connects */
export function screenChoices(show: ShowState | null): DropdownChoice<string>[] {
	if (!show) return ['1', '2', '3', '4'].map((id) => ({ id, label: `Display ${id}` }))
	return show.screens.map((screen) => ({
		id: screen.key,
		label: `${screen.key}: ${screen.name}${screen.open ? '' : ' (not open to devices)'}`,
	}))
}

/** The first screen that can be used, for new actions and feedbacks */
export function defaultScreen(show: ShowState | null): string {
	return show?.screens.find((screen) => screen.open)?.key ?? show?.screens[0]?.key ?? '1'
}

export function findScreen(show: ShowState | null, key: unknown): ScreenState | undefined {
	const target = parseTarget(String(key))
	if (!target) return undefined
	const wanted = 'number' in target ? String(target.number) : target.id
	return show?.screens.find((screen) => screen.key === wanted)
}

/** What a switch asks for, given how things are now */
export function wants(state: Switch, now: boolean): boolean {
	return state === 'toggle' ? !now : state === 'on'
}
