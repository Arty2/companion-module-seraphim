import { once } from 'node:events'
import { afterEach, beforeAll, beforeEach, describe, expect, test, vi } from 'vitest'
import { SeraphimClient, type ClientSettings } from '../src/client.js'
import { makeCertificate, type TestCertificate } from './certificate.js'
import { FakeSeraphim, PIN } from './FakeSeraphim.js'

let certificate: TestCertificate
let otherCertificate: TestCertificate
beforeAll(() => {
	certificate = makeCertificate()
	otherCertificate = makeCertificate()
})

let seraphim: FakeSeraphim
let port: number
const clients: SeraphimClient[] = []

beforeEach(async () => {
	seraphim = new FakeSeraphim(certificate)
	port = await seraphim.listen()
})
afterEach(async () => {
	for (const client of clients.splice(0)) client.close()
	await seraphim.close()
})

function makeClient(settings: Partial<ClientSettings> = {}): SeraphimClient {
	const client = new SeraphimClient({ host: '127.0.0.1', port, pin: '', session: '', fingerprint: '', ...settings })
	clients.push(client)
	return client
}

async function connect(settings: Partial<ClientSettings> = { pin: PIN }): Promise<SeraphimClient> {
	const client = makeClient(settings)
	const state = once(client, 'state')
	client.start()
	await state
	return client
}

/** A login to come back with */
async function login(): Promise<{ session: string; fingerprint: string }> {
	const client = makeClient({ pin: PIN })
	const joined = once(client, 'joined')
	client.start()
	const [kept] = await joined
	client.close()
	seraphim.log.length = 0
	return kept
}

describe('joining', () => {
	test('joins with the PIN, and tells the login and certificate to keep', async () => {
		const kept = await login()
		expect([...seraphim.sessions]).toEqual([kept.session.replace('seraphim=', '')])
		expect(kept.fingerprint).toBe(certificate.fingerprint.replaceAll(':', ''))
	})

	test('comes back with its login, without the PIN', async () => {
		await connect(await login())
		expect(seraphim.log).toEqual(['GET /me', 'GET /events'])
	})

	test('joins again when its login is no longer known', async () => {
		const kept = await login()
		seraphim.sessions.clear()
		await connect({ ...kept, pin: PIN })
		expect(seraphim.log).toEqual(['GET /me', 'POST /join', 'GET /events'])
	})

	test('stops at a wrong PIN, so as not to be locked out', async () => {
		const client = makeClient({ pin: '0000' })
		const stopped = once(client, 'stopped')
		client.start()
		expect(await stopped).toEqual(['pin-wrong'])
		expect(seraphim.log).toEqual(['POST /join'])
	})

	test('asks for the PIN with neither it nor a login', async () => {
		const client = makeClient()
		const stopped = once(client, 'stopped')
		client.start()
		expect(await stopped).toEqual(['pin-needed'])
	})

	test('waits as long as Seraphim says before trying the PIN again', async () => {
		seraphim.wait = 1
		const client = makeClient({ pin: PIN })
		const lost = once(client, 'lost')
		const state = once(client, 'state')
		client.start()
		expect((await lost)[0]).toContain('another 1s')
		seraphim.wait = 0
		await state
	})
})

describe('the certificate', () => {
	test('one it does not expect is sent nothing, neither login nor PIN', async () => {
		const client = makeClient({ ...(await login()), pin: PIN, fingerprint: otherCertificate.fingerprint })
		const stopped = once(client, 'stopped')
		client.start()
		expect(await stopped).toEqual(['certificate'])
		expect(seraphim.log).toEqual([])
	})

	test('takes the fingerprint as Seraphim shows it', async () => {
		await connect({ pin: PIN, fingerprint: certificate.fingerprint.toLowerCase() })
	})

	test('a login is not sent without a fingerprint to know its Seraphim by', async () => {
		const client = makeClient({ ...(await login()), fingerprint: '' })
		const stopped = once(client, 'stopped')
		client.start()
		expect(await stopped).toEqual(['pin-needed'])
		expect(seraphim.log).toEqual([])
	})
})

describe('the show', () => {
	test('hears of every change', async () => {
		const client = await connect()
		const state = once(client, 'state')
		seraphim.show.panic = true
		seraphim.publish()
		expect((await state)[0].show.panic).toBe(true)
	})

	test('stops at a version of the state it does not know', async () => {
		seraphim.show.version = 2
		const client = makeClient({ pin: PIN })
		const stopped = once(client, 'stopped')
		client.start()
		expect(await stopped).toEqual(['version'])
	})

	test('waits for a show while Seraphim has only just started', async () => {
		seraphim.show.version = 0
		const client = makeClient({ pin: PIN })
		const states: number[] = []
		client.on('state', ({ show }) => states.push(show.version))
		client.start()
		await vi.waitFor(() => expect(seraphim.log).toContain('GET /events'))
		seraphim.show.version = 1
		seraphim.publish()
		await vi.waitFor(() => expect(states).toEqual([1]))
	})

	test("follows the clock of Seraphim's PC", async () => {
		seraphim.clockAhead = 90_000
		const client = await connect()
		expect(Math.abs(client.now() - Date.now() - 90_000)).toBeLessThan(500)
	})
})

describe('requests', () => {
	test('are carried out in order', async () => {
		const client = await connect()
		await Promise.all(
			[10, 20, 30, 40].map(async (percent) => client.request({ command: 'volume', percent, fade: false })),
		)
		expect(seraphim.done).toEqual(
			[10, 20, 30, 40].map((percent) => ({ version: 1, command: 'volume', percent, fade: false })),
		)
	})

	test("throw with Seraphim's reason when refused", async () => {
		const client = await connect()
		seraphim.refusal = { status: 403, error: ['failed', "that screen isn't open to devices"] }
		await expect(client.request({ command: 'panic', state: 'on' })).rejects.toThrow("that screen isn't open to devices")
		// Seraphim answers 200 for one it tried
		seraphim.refusal = { status: 200, error: ['not_found', 'no sound on button 8'] }
		await expect(client.request({ command: 'panic', state: 'on' })).rejects.toThrow('no sound on button 8')
	})

	test('throw while not connected', async () => {
		await expect(makeClient().request({ command: 'panic', state: 'on' })).rejects.toThrow('Not connected')
	})
})

describe('losing the connection', () => {
	test('comes back by itself with its login', async () => {
		const client = await connect()
		seraphim.log.length = 0
		const lost = once(client, 'lost')
		const state = once(client, 'state')
		seraphim.dropStreams()
		await lost
		await expect(client.request({ command: 'panic', state: 'on' })).rejects.toThrow('Not connected')
		await state
		expect(seraphim.log).toEqual(['GET /me', 'GET /events'])
	})

	test('keeps trying until Seraphim is there', async () => {
		await seraphim.close()
		const client = makeClient({ pin: PIN })
		const lost = once(client, 'lost')
		const state = once(client, 'state')
		client.start()
		expect((await lost)[0]).toContain('switch Devices on')
		seraphim = new FakeSeraphim(certificate)
		await seraphim.listen(port)
		await state
	})

	test('stays away when disconnected on the PC', async () => {
		const client = await connect()
		const stopped = once(client, 'stopped')
		seraphim.log.length = 0
		seraphim.disconnectDevices()
		expect(await stopped).toEqual(['removed'])
		await new Promise((resolve) => setTimeout(resolve, 1200))
		expect(seraphim.log).toEqual([])
	})

	test('closing it is the end of it', async () => {
		const client = await connect()
		const lost = vi.fn()
		client.on('lost', lost)
		client.close()
		seraphim.log.length = 0
		await new Promise((resolve) => setTimeout(resolve, 1200))
		expect(lost).not.toHaveBeenCalled()
		expect(seraphim.log).toEqual([])
	})
})
