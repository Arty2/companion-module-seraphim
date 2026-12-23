import http from 'node:http'
import https from 'node:https'
import type { AddressInfo } from 'node:net'
import type { ShowState } from '../src/protocol.js'
import type { TestCertificate } from './certificate.js'

export const PIN = '4817'

export function makeShow(): ShowState {
	return {
		version: 1,
		utc_offset_secs: 0,
		preview_on: false,
		panic: false,
		screens: [],
		sounds: [],
		music: false,
		volume: null,
	}
}

/** Seraphim's Devices server, as much of it as the client meets, with the answers a test wants */
export class FakeSeraphim {
	readonly #server: https.Server
	readonly #streams = new Set<http.ServerResponse>()
	readonly sessions = new Set<string>()
	/** Each request but the clock's, as `METHOD path` */
	readonly log: string[] = []
	readonly done: unknown[] = []
	show = makeShow()
	/** How far its clock is ahead, ms */
	clockAhead = 0
	/** Seconds to wait before another PIN, answered to any */
	wait = 0
	/** Answers to /do in place of done */
	refusal: { status: number; error: [string, string] } | null = null

	constructor(certificate: TestCertificate) {
		this.#server = https.createServer(
			// As Schannel is set up in Seraphim
			{ key: certificate.key, cert: certificate.cert, maxVersion: 'TLSv1.2' },
			(req, res) => void this.#answer(req, res),
		)
	}

	async listen(port = 0): Promise<number> {
		await new Promise<void>((resolve) => this.#server.listen(port, '127.0.0.1', resolve))
		return (this.#server.address() as AddressInfo).port
	}

	async close(): Promise<void> {
		const closed = new Promise((resolve) => this.#server.close(resolve))
		this.#server.closeAllConnections()
		await closed
	}

	publish(): void {
		for (const stream of this.#streams) this.#sendState(stream)
	}

	/** Disconnects every device, as from the list on the PC */
	disconnectDevices(): void {
		this.sessions.clear()
		for (const stream of this.#streams) stream.end('event: gone\ndata: {}\n\n')
	}

	/** Ends every event stream, as a network fault would */
	dropStreams(): void {
		for (const stream of this.#streams) stream.destroy()
	}

	#sendState(stream: http.ServerResponse): void {
		const state = { me: { name: 'Device', role: 'control' }, show: this.show }
		stream.write(`event: state\ndata: ${JSON.stringify(state)}\n\n`)
	}

	async #answer(req: http.IncomingMessage, res: http.ServerResponse): Promise<void> {
		let text = ''
		for await (const chunk of req) text += String(chunk)
		const json = (status: number, body: unknown, headers: http.OutgoingHttpHeaders = {}): void => {
			res.writeHead(status, { 'Content-Type': 'application/json', ...headers }).end(JSON.stringify(body))
		}
		if (req.url === '/time') {
			json(200, { ms: Date.now() + this.clockAhead })
			return
		}
		this.log.push(`${req.method} ${req.url}`)

		if (req.url === '/join') {
			if (this.wait) {
				json(429, { wait: this.wait })
			} else if (JSON.parse(text).pin !== PIN) {
				json(403, { wait: 0 })
			} else {
				const token = `a${this.log.length}`.padEnd(32, '0')
				this.sessions.add(token)
				json(200, {}, { 'Set-Cookie': `seraphim=${token}; Path=/; Secure; HttpOnly; SameSite=Strict; Max-Age=1` })
			}
			return
		}
		if (!this.sessions.has(req.headers.cookie?.replace('seraphim=', '') ?? '')) {
			res.writeHead(401).end()
			return
		}
		switch (req.url) {
			case '/me':
				json(200, {})
				break
			case '/do':
				this.done.push(JSON.parse(text))
				if (this.refusal) json(this.refusal.status, { version: 1, ok: false, error: this.refusal.error })
				else json(200, { version: 1, ok: true })
				break
			case '/events':
				res.writeHead(200, { 'Content-Type': 'text/event-stream' })
				this.#streams.add(res)
				res.on('close', () => this.#streams.delete(res))
				this.#sendState(res)
				break
			default:
				res.writeHead(404).end()
		}
	}
}
