import { EventEmitter } from 'node:events'
import http from 'node:http'
import type { Duplex } from 'node:stream'
import tls from 'node:tls'
import { PROTOCOL_VERSION, type Request, type StateEvent } from './protocol.js'

const COOKIE = /^([^=;\s]+=[0-9a-f]+)/i
const CONNECT_TIMEOUT = 5000
/** Seraphim gives itself 2s to answer */
const REQUEST_TIMEOUT = 5000
/** Seraphim says it's still there every 5s: three missed is a lost connection */
const QUIET_TIMEOUT = 16000
/** Seraphim closes a connection after 10s without a request: let go of it well before */
const IDLE_TIMEOUT = 6000
const CLOCK_INTERVAL = 60000
const RETRY_DELAYS = [1000, 2000, 5000, 10000]
/** Far more than any answer or event */
const MAX_BYTES = 4 * 1024 * 1024

/** Why the client stopped, until its settings are changed */
export type StopReason =
	/** There's no login, and no PIN to get one with */
	| 'pin-needed'
	| 'pin-wrong'
	/** Someone disconnected this device in Seraphim */
	| 'removed'
	| 'certificate'
	/** Seraphim speaks another version of the protocol */
	| 'version'

export interface ClientSettings {
	host: string
	port: number
	pin: string
	/** The login from an earlier join, or empty */
	session: string
	/** The SHA-256 fingerprint of the certificate to expect, or empty to take the first one seen */
	fingerprint: string
}

interface ClientEvents {
	/** Every state is whole, not a change from the last */
	state: [event: StateEvent]
	/** Joined: keep these for the next start */
	joined: [login: { session: string; fingerprint: string }]
	/** The connection was lost or not made. It is tried again */
	lost: [reason: string]
	stopped: [reason: StopReason]
}

class Stopped extends Error {
	constructor(readonly reason: StopReason) {
		super(reason)
	}
}

/** Seraphim makes it wait before another PIN is tried */
class Wait extends Error {
	constructor(readonly seconds: number) {
		super(`Seraphim takes no PIN for another ${seconds}s, after wrong ones`)
	}
}

export function normaliseFingerprint(text: string): string {
	return text.replace(/[^0-9a-f]/gi, '').toUpperCase()
}

/**
 * TLS connections to a server with a certificate of its own, known by its fingerprint. That is checked before anything
 * is sent.
 */
class PinnedAgent extends http.Agent {
	constructor(
		private readonly settings: ClientSettings,
		private readonly checkCertificate: (fingerprint: string) => boolean,
	) {
		// One connection, so that requests are carried out in the order they're made
		super({ keepAlive: true, maxSockets: 1, timeout: IDLE_TIMEOUT })
	}

	override createConnection(
		_options: http.ClientRequestArgs,
		callback: (err: Error | null, stream: Duplex) => void,
	): undefined {
		const socket = tls.connect({
			host: this.settings.host,
			port: this.settings.port,
			// No authority signs it: the fingerprint is checked instead
			rejectUnauthorized: false,
		})
		socket.setNoDelay(true)
		const fail = (err: Error): void => {
			clearTimeout(timer)
			socket.destroy()
			callback(err, socket)
		}
		const timer = setTimeout(() => fail(new Error('Timed out connecting')), CONNECT_TIMEOUT)
		socket.once('error', fail)
		socket.once('secureConnect', () => {
			clearTimeout(timer)
			socket.off('error', fail)
			if (!this.checkCertificate(normaliseFingerprint(socket.getPeerCertificate().fingerprint256 ?? ''))) {
				fail(new Stopped('certificate'))
				return
			}
			callback(null, socket)
		})
	}
}

interface Answer {
	status: number
	body: any
	session: string | null
}

/**
 * One of Seraphim's devices, as a phone with its remote is: joins with the PIN, is sent the show's state after every
 * change, and makes requests. Connects again by itself.
 */
export class SeraphimClient extends EventEmitter<ClientEvents> {
	readonly #settings: ClientSettings
	readonly #requests: PinnedAgent
	readonly #events: PinnedAgent
	#session: string
	#fingerprint: string
	#closed = false
	#connected = false
	#failures = 0
	#retry: NodeJS.Timeout | undefined
	#clock: NodeJS.Timeout | undefined
	#stream: http.ClientRequest | undefined
	/** What to add to this computer's clock to get Seraphim's, ms */
	#clockOffset = 0

	constructor(settings: ClientSettings) {
		super()
		this.#settings = settings
		this.#fingerprint = normaliseFingerprint(settings.fingerprint)
		// A login is only good for the Seraphim it's from: without its certificate it isn't sent to anyone
		this.#session = this.#fingerprint ? settings.session : ''

		const check = (seen: string): boolean => {
			if (!seen) return false
			this.#fingerprint ||= seen
			return this.#fingerprint === seen
		}
		this.#requests = new PinnedAgent(settings, check)
		this.#events = new PinnedAgent(settings, check)
	}

	/** Unix milliseconds by the clock of Seraphim's PC */
	now(): number {
		return Date.now() + this.#clockOffset
	}

	start(): void {
		void this.#connect()
	}

	close(): void {
		this.#closed = true
		this.#disconnect()
		this.removeAllListeners()
	}

	/**
	 * Has Seraphim do something
	 * @throws when it isn't connected, or with Seraphim's reason why it won't
	 */
	async request(request: Request): Promise<void> {
		if (!this.#connected) throw new Error('Not connected to Seraphim')
		const { status, body } = await this.#ask('POST', '/do', { version: PROTOCOL_VERSION, ...request })
		if (status === 200 && body?.ok) return
		const why = Array.isArray(body?.error) ? body.error[1] : undefined
		throw new Error(typeof why === 'string' ? `Seraphim: ${why}` : `Seraphim answered ${status}`)
	}

	async #connect(): Promise<void> {
		try {
			if (this.#session) {
				const { status } = await this.#ask('GET', '/me')
				if (status === 401) this.#session = ''
				else if (status !== 200) throw new Error(`Seraphim answered ${status}`)
			}
			if (this.#closed) return
			if (!this.#session) await this.#join()
			await this.#measureClock()
			if (this.#closed) return
			this.#listen()
		} catch (e) {
			this.#lose(e)
		}
	}

	async #join(): Promise<void> {
		if (!this.#settings.pin) throw new Stopped('pin-needed')
		const { status, body, session } = await this.#ask('POST', '/join', { pin: this.#settings.pin, remember: true })
		if (status === 403) throw new Stopped('pin-wrong')
		if (status === 429) throw new Wait(Number(body?.wait) || 60)
		if (status === 503 && body?.full) throw new Error('Seraphim has too many devices')
		if (status !== 200 || !session) throw new Error(`Seraphim answered ${status}`)
		this.#session = session
		if (!this.#closed) this.emit('joined', { session, fingerprint: this.#fingerprint })
	}

	/** The offset of the quickest of a few round trips is the closest */
	async #measureClock(): Promise<void> {
		let best = Infinity
		for (let i = 0; i < 3; i++) {
			const sent = Date.now()
			const { status, body } = await this.#ask('GET', '/time')
			const took = Date.now() - sent
			if (status !== 200 || typeof body?.ms !== 'number' || took >= best) continue
			best = took
			this.#clockOffset = Math.round(body.ms - (sent + took / 2))
		}
	}

	/** Follows the show's state, a stream of server-sent events */
	#listen(): void {
		const stream = this.#open(this.#events, 'GET', '/events')
		this.#stream = stream
		const lose = (reason: unknown): void => {
			if (this.#stream === stream) this.#lose(reason)
		}
		stream.setTimeout(QUIET_TIMEOUT, () => stream.destroy(new Error('Seraphim went quiet')))
		stream.on('error', lose)
		stream.on('response', (response) => {
			if (response.statusCode !== 200) {
				response.resume()
				lose(new Error(`Seraphim answered ${response.statusCode}`))
				return
			}
			let text = ''
			response.setEncoding('utf8')
			response.on('error', lose)
			response.on('close', () => lose(new Error('Seraphim closed the connection')))
			response.on('data', (chunk: string) => {
				text += chunk
				if (text.length > MAX_BYTES) stream.destroy(new Error('Too long an event'))
				const events = text.split('\n\n')
				text = events.pop() ?? ''
				try {
					for (const event of events) {
						if (this.#stream !== stream) return
						this.#hear(event)
					}
				} catch (e) {
					lose(e)
				}
			})
		})
		stream.end()
		this.#clock = setInterval(() => {
			// A lost connection is found by the stream
			this.#measureClock().catch(() => {})
		}, CLOCK_INTERVAL)
	}

	#hear(event: string): void {
		const field = (name: string): string | undefined =>
			event
				.split('\n')
				.find((line) => line.startsWith(`${name}: `))
				?.slice(name.length + 2)

		switch (field('event')) {
			case 'state': {
				const state = JSON.parse(field('data') ?? '') as StateEvent
				// Its server has just started, and doesn't know the show yet
				if (state.show.version === 0) break
				if (state.show.version !== PROTOCOL_VERSION) throw new Stopped('version')
				this.#connected = true
				this.#failures = 0
				this.emit('state', state)
				break
			}
			case 'gone':
				throw new Stopped('removed')
		}
	}

	#disconnect(): void {
		this.#connected = false
		clearTimeout(this.#retry)
		clearInterval(this.#clock)
		const stream = this.#stream
		this.#stream = undefined
		stream?.destroy()
		this.#requests.destroy()
		this.#events.destroy()
	}

	#lose(reason: unknown): void {
		if (this.#closed) return
		this.#disconnect()

		if (reason instanceof Stopped) {
			this.#closed = true
			this.emit('stopped', reason.reason)
			return
		}
		const delay =
			reason instanceof Wait ? reason.seconds * 1000 : RETRY_DELAYS[Math.min(this.#failures++, RETRY_DELAYS.length - 1)]
		this.#retry = setTimeout(() => void this.#connect(), delay)
		this.emit('lost', describe(reason))
	}

	#open(agent: http.Agent, method: string, path: string, body?: string): http.ClientRequest {
		return http.request({
			agent,
			host: this.#settings.host,
			port: this.#settings.port,
			method,
			path,
			headers: {
				'User-Agent': 'Bitfocus Companion',
				...(this.#session && { Cookie: this.#session }),
				...(body !== undefined && { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(body) }),
			},
		})
	}

	async #ask(method: string, path: string, data?: object): Promise<Answer> {
		const body = data && JSON.stringify(data)
		return new Promise((resolve, reject) => {
			const request = this.#open(this.#requests, method, path, body)
			const timer = setTimeout(() => request.destroy(new Error('Seraphim did not answer')), REQUEST_TIMEOUT)
			request.on('close', () => clearTimeout(timer))
			request.on('error', reject)
			request.on('response', (response) => {
				let text = ''
				response.setEncoding('utf8')
				response.on('error', reject)
				response.on('data', (chunk: string) => {
					text += chunk
					if (text.length > MAX_BYTES) request.destroy(new Error('Too long an answer'))
				})
				response.on('end', () => {
					let parsed: unknown = null
					try {
						parsed = JSON.parse(text)
					} catch {
						// Some answers are only a status
					}
					resolve({
						status: response.statusCode ?? 0,
						body: parsed,
						session: COOKIE.exec(response.headers['set-cookie']?.[0] ?? '')?.[1] ?? null,
					})
				})
			})
			request.end(body)
		})
	}
}

function describe(reason: unknown): string {
	const code = (reason as NodeJS.ErrnoException | undefined)?.code
	switch (code) {
		case 'ECONNREFUSED':
			return 'Seraphim is not answering: switch Devices on in its Show panel'
		case 'ENOTFOUND':
		case 'EAI_AGAIN':
			return 'No computer by that name'
		case 'EHOSTUNREACH':
		case 'ENETUNREACH':
			return "Can't reach that address"
		default:
			return reason instanceof Error ? reason.message : String(reason)
	}
}
