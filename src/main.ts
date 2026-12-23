import { InstanceBase, InstanceStatus, type SomeCompanionConfigField } from '@companion-module/base'
import { UpdateActions, type ActionsSchema } from './actions.js'
import { SeraphimClient, type StopReason } from './client.js'
import { GetConfigFields, type ModuleConfig, type ModuleSecrets } from './config.js'
import { TIMED_FEEDBACKS, UpdateFeedbacks, type FeedbacksSchema } from './feedbacks.js'
import { DEFAULT_PORT, type Request, type ScreenState, type ShowState, type StateEvent } from './protocol.js'
import { nowAt, timerFace, type TimerFace } from './timer.js'
import { UpgradeScripts } from './upgrades.js'
import { variableDefinitions, variableValues, type VariablesSchema } from './variables.js'

export type ModuleSchema = {
	config: ModuleConfig
	secrets: ModuleSecrets
	actions: ActionsSchema
	feedbacks: FeedbacksSchema
	variables: VariablesSchema
}

export { UpgradeScripts }

const STOPPED: Record<StopReason, [InstanceStatus, string]> = {
	'pin-needed': [InstanceStatus.AuthenticationFailure, 'Enter the PIN that Devices shows in Seraphim'],
	'pin-wrong': [InstanceStatus.AuthenticationFailure, 'Wrong PIN: enter the one Devices shows in Seraphim now'],
	removed: [InstanceStatus.AuthenticationFailure, 'Disconnected in Seraphim: enter the PIN to join again'],
	certificate: [
		InstanceStatus.AuthenticationFailure,
		'This is not the Seraphim it joined: its certificate is another. If that is expected, empty the fingerprint and enter the PIN',
	],
	version: [InstanceStatus.BadConfig, 'This version of Seraphim needs another version of the module'],
}

export default class ModuleInstance extends InstanceBase<ModuleSchema> {
	#config!: ModuleConfig
	#secrets: ModuleSecrets = {}
	#client: SeraphimClient | undefined
	#tick: NodeJS.Timeout | undefined
	/** What the definitions were last made for */
	#screens = ''
	#variables = new Set<string>()
	#values: VariablesSchema = {}

	/** The show as Seraphim last told it. Null while it isn't connected, or may only watch */
	show: ShowState | null = null

	async init(config: ModuleConfig, _isFirstInit: boolean, secrets: ModuleSecrets): Promise<void> {
		this.#updateDefinitions()
		this.#connect(config, secrets)
	}

	async configUpdated(config: ModuleConfig, secrets: ModuleSecrets): Promise<void> {
		this.#connect(config, secrets)
	}

	async destroy(): Promise<void> {
		this.#client?.close()
		clearTimeout(this.#tick)
	}

	getConfigFields(): SomeCompanionConfigField[] {
		return GetConfigFields()
	}

	/** Has Seraphim do something, or throws why not */
	async request(request: Request): Promise<void> {
		if (!this.#client) throw new Error('Not connected to Seraphim')
		await this.#client.request(request)
	}

	/** What the timer on a screen shows now */
	timerOf(screen: ScreenState): TimerFace {
		const now = nowAt(this.#client?.now() ?? Date.now(), this.show?.utc_offset_secs ?? 0)
		return timerFace(screen.live.clock, now)
	}

	#connect(config: ModuleConfig, secrets: ModuleSecrets | undefined): void {
		this.#client?.close()
		this.#client = undefined
		this.#config = config
		this.#secrets = secrets ?? {}
		this.#setShow(null)

		const host = config.host?.trim()
		if (!host) {
			this.updateStatus(InstanceStatus.BadConfig, 'Enter the address of the PC Seraphim runs on')
			return
		}
		this.updateStatus(InstanceStatus.Connecting)

		const client = new SeraphimClient({
			host,
			port: config.port || DEFAULT_PORT,
			pin: this.#secrets.pin?.trim() ?? '',
			session: this.#secrets.session ?? '',
			fingerprint: config.fingerprint ?? '',
		})
		this.#client = client
		client.on('joined', ({ session, fingerprint }) => {
			this.#save({ ...this.#config, fingerprint }, { pin: '', session })
			this.log('info', `Joined Seraphim, whose certificate has the fingerprint ${fingerprint}`)
		})
		client.on('state', (event) => this.#onState(event))
		client.on('lost', (reason) => {
			this.#setShow(null)
			this.updateStatus(InstanceStatus.ConnectionFailure, reason)
		})
		client.on('stopped', (reason) => {
			this.#setShow(null)
			if (reason === 'removed') this.#save(this.#config, { pin: '', session: '' })
			this.updateStatus(...STOPPED[reason])
		})
		client.start()
	}

	#save(config: ModuleConfig, secrets: ModuleSecrets): void {
		this.#config = config
		this.#secrets = secrets
		this.saveConfig(config, secrets)
	}

	#onState({ me, show }: StateEvent): void {
		if (me.role === 'control') {
			this.#setShow(show)
			this.updateStatus(InstanceStatus.Ok)
		} else {
			this.#setShow(null)
			this.updateStatus(
				InstanceStatus.InsufficientPermissions,
				`Switch "${me.name}" to Control under Devices in Seraphim`,
			)
		}
	}

	#setShow(show: ShowState | null): void {
		this.show = show
		// They stay as they were while it isn't connected
		if (show && this.#screens !== screensKey(show)) this.#updateDefinitions()
		this.#updateValues()
		this.checkAllFeedbacks()

		clearTimeout(this.#tick)
		if (show) this.#scheduleTick()
	}

	#updateDefinitions(): void {
		this.#screens = screensKey(this.show)
		UpdateActions(this)
		UpdateFeedbacks(this)
		const variables = variableDefinitions(this.show)
		this.#variables = new Set(Object.keys(variables))
		this.setVariableDefinitions(variables)
	}

	/** Moves the timers on as a second passes on Seraphim's PC */
	#scheduleTick(): void {
		const now = this.#client?.now() ?? Date.now()
		// A little after it, as timeouts can come early
		this.#tick = setTimeout(
			() => {
				this.#updateValues()
				this.checkFeedbacks(...TIMED_FEEDBACKS)
				this.#scheduleTick()
			},
			1000 - (now % 1000) + 5,
		)
	}

	#updateValues(): void {
		const values = variableValues(this.show, (screen) => this.timerOf(screen))
		const changed: VariablesSchema = {}
		for (const id of this.#variables) {
			if (values[id] !== this.#values[id]) changed[id] = values[id]
		}
		this.#values = values
		if (Object.keys(changed).length > 0) this.setVariableValues(changed)
	}
}

function screensKey(show: ShowState | null): string {
	return JSON.stringify(show?.screens.map((screen) => [screen.key, screen.name, screen.open]) ?? null)
}
