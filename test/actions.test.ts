import { beforeEach, describe, expect, test } from 'vitest'
import { UpdateActions } from '../src/actions.js'
import type { Request, ShowState } from '../src/protocol.js'
import { makeShow } from './FakeSeraphim.js'

let show: ShowState
let sent: Request[]
let run: (action: string, options: Record<string, unknown>) => Promise<void>

beforeEach(() => {
	show = makeShow()
	sent = []
	const empty = { clock: null, message: '', media: null, mask: null, pattern: null }
	show.screens = [
		{
			key: '2',
			name: 'Projector',
			audience: true,
			open: true,
			blackout: false,
			live: empty,
			own: empty,
			staged: { timer: false, media: false, mask: false, pattern: false },
		},
	]
	let definitions: any
	UpdateActions({
		show,
		request: async (request: Request) => void sent.push(request),
		setActionDefinitions: (made: unknown) => (definitions = made),
	} as any)
	run = async (action, options) => definitions[action].callback({ options })
})

function setClock(running: boolean): void {
	const mode = { kind: 'minutes', secs: 900 } as const
	show.screens[0].own = {
		...show.screens[0].own,
		clock: { mode, total_secs: 900, ends_at: 5000, paused_at: running ? null : 4000 },
	}
}

const target = { number: 2 }

describe('timers', () => {
	test.each([
		['15', true, { do: 'start', secs: 900 }],
		['18:30', true, { do: 'to', minute_of_day: 1110 }],
		['0', true, { do: 'stopwatch' }],
		['15', false, { do: 'set', mode: { kind: 'minutes', secs: 900 } }],
	])('sets %s, started: %s', async (time, start, timer) => {
		await run('timer_set', { screen: '2', time, start, hold: false })
		expect(sent).toEqual([{ command: 'timer', target, timer, hold: false }])
	})

	test('says when a time is not one', async () => {
		await expect(run('timer_set', { screen: '2', time: 'soon', start: true, hold: false })).rejects.toThrow('"soon"')
		expect(sent).toEqual([])
	})

	test.each([
		['start', false, 1],
		['start', true, 0],
		['pause', true, 1],
		['pause', false, 0],
		['toggle', true, 1],
		['toggle', false, 1],
	])('%s while running is %s sends %i', async (what, running, times) => {
		setClock(running)
		await run('timer_run', { screen: '2', run: what, hold: true })
		expect(sent).toHaveLength(times)
	})
})

test('a message is made one line, and limited', async () => {
	await run('message', { screen: 'v1', text: ' Two\nminutes ', hold: false })
	expect(sent).toEqual([
		{ command: 'timer', target: { id: 'V1' }, timer: { do: 'message', text: 'Two minutes' }, hold: false },
	])
	await expect(run('message', { screen: '2', text: 'x'.repeat(501), hold: false })).rejects.toThrow('500')
})

test('a section is only named when there is one', async () => {
	await run('live', { screen: '2', section: 'all', state: 'on' })
	await run('clear', { screen: '2', section: 'media' })
	expect(sent).toEqual([
		{ command: 'live', target, state: 'on' },
		{ command: 'clear', target, section: 'media' },
	])
})

test('a sound toggles by whether it plays, and is counted from 0', async () => {
	show.sounds = [{ number: 4, filled: true, playing: false, looping: false }]
	await run('sound', { number: 4, action: 'toggle' })
	show.sounds[0].playing = true
	await run('sound', { number: 4, action: 'toggle' })
	expect(sent).toEqual([
		{ command: 'sound', slot: 3, action: 'play' },
		{ command: 'sound', slot: 3, action: 'stop' },
	])
})

test('the volume stays within 0 and 100', async () => {
	await expect(run('volume_adjust', { change: 5, fade: false })).rejects.toThrow()
	show.volume = { percent: 98, muted: false }
	await run('volume_adjust', { change: 5, fade: false })
	expect(sent).toEqual([{ command: 'volume', percent: 100, fade: false }])
})

test('a screen has to be a number or a virtual one', async () => {
	await expect(run('blackout', { screen: 'all', state: 'on' })).rejects.toThrow('"all" is not a screen')
})
