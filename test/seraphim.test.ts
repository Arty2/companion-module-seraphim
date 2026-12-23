/**
 * Against Seraphim's own server, with its made-up show. It needs its demo, built in a checkout of
 * https://github.com/Arty2/seraphim with `cargo build -p seraphim-remote --example demo`, and these to be set:
 *  - SERAPHIM_DEMO: the program that makes, target/debug/examples/demo
 *  - SERAPHIM_VECTORS: crates/seraphim-remote/web/vectors.json
 */
import { spawn, type ChildProcess } from 'node:child_process'
import { once } from 'node:events'
import fs from 'node:fs'
import net, { type AddressInfo } from 'node:net'
import { createInterface } from 'node:readline'
import tls from 'node:tls'
import { afterAll, beforeAll, describe, expect, test, vi } from 'vitest'
import { SeraphimClient } from '../src/client.js'
import type { Request, ScreenState, StateEvent } from '../src/protocol.js'
import { isRunning, parseTimer, timerFace } from '../src/timer.js'
import { makeCertificate } from './certificate.js'

const { SERAPHIM_DEMO, SERAPHIM_VECTORS } = process.env

describe.skipIf(!SERAPHIM_VECTORS)("Seraphim's test vectors", () => {
	const vectors = SERAPHIM_VECTORS && JSON.parse(fs.readFileSync(SERAPHIM_VECTORS, 'utf8'))

	test('timers', () => {
		expect(vectors.faces.length).toBeGreaterThan(0)
		for (const { clock, face, now, running } of vectors.faces) {
			const got = timerFace(clock, now)
			const text = (face.plus ? '+' : '') + face.digits
			expect({ clock, now, text: got.text }).toEqual({ clock, now, text })
			expect(isRunning(clock)).toBe(running)
			if (['warning', 'over', 'paused'].includes(face.band)) expect(got.phase).toBe(face.band)
			else expect(['clock', 'ready', 'running']).toContain(got.phase)
		}
	})

	test('typed times', () => {
		expect(vectors.typed.length).toBeGreaterThan(0)
		for (const { typed, mode } of vectors.typed) {
			expect({ typed, mode: parseTimer(typed) }).toEqual({ typed, mode })
		}
	})
})

describe.skipIf(!SERAPHIM_DEMO)("Seraphim's server", () => {
	let demo: ChildProcess
	let front: tls.Server
	let client: SeraphimClient
	let last: StateEvent

	const projector = (): ScreenState => last.show.screens.find((screen) => screen.key === '2')!
	const target = { number: 2 }

	beforeAll(async () => {
		const free = net.createServer().listen(0, '127.0.0.1')
		await once(free, 'listening')
		const { port } = free.address() as AddressInfo
		free.close()

		demo = spawn(SERAPHIM_DEMO!, [String(port)], { stdio: ['pipe', 'pipe', 'inherit'] })
		const [link] = await once(createInterface(demo.stdout!), 'line')
		const pin = String(link).split('#')[1]

		// Windows does TLS for Seraphim, so the demo has none: it is put in front
		const certificate = makeCertificate()
		front = tls.createServer({ key: certificate.key, cert: certificate.cert, maxVersion: 'TLSv1.2' }, (socket) => {
			const inner = net.connect(port, 'localhost')
			socket.pipe(inner).pipe(socket)
			socket.on('error', () => inner.destroy())
			inner.on('error', () => socket.destroy())
		})
		front.listen(0, '127.0.0.1')
		await once(front, 'listening')

		client = new SeraphimClient({
			host: '127.0.0.1',
			port: (front.address() as AddressInfo).port,
			pin,
			session: '',
			fingerprint: certificate.fingerprint,
		})
		client.on('state', (state) => (last = state))
		client.on('lost', (reason) => console.warn('lost:', reason))
		client.on('stopped', (reason) => console.warn('stopped:', reason))
		client.start()
		await vi.waitFor(() => expect(last).toBeDefined(), 5000)
	})
	afterAll(() => {
		client?.close()
		front?.close()
		demo?.kill()
	})

	test('lets it only watch until it is given Control', async () => {
		expect(last.me.role).toBe('watch')
		await expect(client.request({ command: 'panic', state: 'on' })).rejects.toThrow('only watches')
		demo.stdin!.write('control\n')
		await vi.waitFor(() => expect(last.me.role).toBe('control'), 3000)
	})

	test('a blackout shows in the state', async () => {
		await client.request({ command: 'blackout', target, state: 'on' })
		await vi.waitFor(() => expect(projector().blackout).toBe(true))
		await client.request({ command: 'blackout', target, state: 'off' })
		await vi.waitFor(() => expect(projector().blackout).toBe(false))
	})

	test('a timer is set, started, paused and taken away', async () => {
		const timer = async (change: (Request & { command: 'timer' })['timer']): Promise<void> =>
			client.request({ command: 'timer', target, timer: change, hold: true })

		await timer({ do: 'set', mode: { kind: 'minutes', secs: 600 } })
		await vi.waitFor(() => expect(projector().live.clock).toMatchObject({ mode: { secs: 600 }, ends_at: null }))
		await timer({ do: 'pause' })
		await vi.waitFor(() => expect(isRunning(projector().live.clock)).toBe(true))
		await timer({ do: 'pause' })
		await vi.waitFor(() => expect(isRunning(projector().live.clock)).toBe(false))
		await timer({ do: 'off' })
		await vi.waitFor(() => expect(projector().live.clock).toBeNull())
	})

	test('refuses a display that is not open to devices', async () => {
		await expect(client.request({ command: 'blackout', target: { number: 1 }, state: 'on' })).rejects.toThrow(
			"isn't open to devices",
		)
	})

	test.each<Request>([
		{ command: 'panic', state: 'off' },
		{ command: 'blackout_others', target, state: 'toggle' },
		{ command: 'blackout_others', target, state: 'toggle' },
		{ command: 'timer', target: { id: 'V1' }, timer: { do: 'message', text: 'Two minutes' }, hold: false },
		{ command: 'live', target, section: 'timer', state: 'off' },
		{ command: 'live', target, state: 'on' },
		{ command: 'clear', target, section: 'pattern' },
		{ command: 'clear', target },
		{ command: 'preview', state: 'toggle' },
		{ command: 'sound', slot: 0, action: 'play' },
		{ command: 'sound', slot: 4, action: { loop: 'on' } },
		{ command: 'sound', action: 'stop' },
		{ command: 'music', state: 'on' },
		{ command: 'music_shuffle' },
		{ command: 'volume', percent: 30, fade: true },
		{ command: 'mute', state: 'toggle', fade: true },
	])('takes %j', async (request) => {
		await client.request(request)
	})

	// The demo's show doesn't do these, but its server has read and allowed them by then
	test.each<Request>([
		{ command: 'timer', target, timer: { do: 'start', secs: 900 }, hold: false },
		{ command: 'timer', target, timer: { do: 'to', minute_of_day: 1110 }, hold: false },
		{ command: 'timer', target, timer: { do: 'stopwatch' }, hold: false },
		{ command: 'timer', target, timer: { do: 'clock' }, hold: false },
		{ command: 'timer', target, timer: { do: 'reset' }, hold: true },
		{ command: 'timer', target, timer: { do: 'lap' }, hold: true },
		{ command: 'timer', target, timer: { do: 'adjust', secs: -60 }, hold: true },
	])('reads %j', async (request) => {
		await expect(client.request(request)).rejects.toThrow('Seraphim: no timer')
	})

	test('stops when disconnected on the PC', async () => {
		const stopped = once(client, 'stopped')
		demo.stdin!.write('off\n')
		expect(await stopped).toEqual(['removed'])
	})
})
