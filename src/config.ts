import { Regex, type SomeCompanionConfigField } from '@companion-module/base'
import { DEFAULT_PORT } from './protocol.js'

export type ModuleConfig = {
	host: string
	port: number
	/** The certificate of the Seraphim it joined, filled in on joining */
	fingerprint: string
}

export type ModuleSecrets = {
	/** Used once, to join, then emptied */
	pin?: string
	/** The login, from joining. Not a field: the user has no use for it */
	session?: string
}

export function GetConfigFields(): SomeCompanionConfigField[] {
	return [
		{
			type: 'static-text',
			id: 'info',
			width: 12,
			label: 'Connecting',
			value:
				'In Seraphim, open Devices from the title bar of the Show panel and switch it on. Enter its address and PIN here, then save. "Device" appears in the list there: switch it to Control.',
		},
		{
			type: 'textinput',
			id: 'host',
			label: 'Address',
			tooltip: 'Of the PC Seraphim runs on. 127.0.0.1 for this one',
			width: 8,
			default: '127.0.0.1',
			regex: Regex.HOSTNAME,
		},
		{
			type: 'number',
			id: 'port',
			label: 'Port',
			width: 4,
			min: 1,
			max: 65535,
			default: DEFAULT_PORT,
		},
		{
			type: 'secret-text',
			id: 'pin',
			label: 'PIN',
			description: 'Only needed to join. It is forgotten after that',
			width: 4,
		},
		{
			type: 'textinput',
			id: 'fingerprint',
			label: 'Certificate fingerprint (SHA-256)',
			description:
				'Filled in on joining. To be sure it is your Seraphim, compare it with the one Devices shows. To join another Seraphim, empty this and enter its PIN',
			width: 8,
			default: '',
		},
	]
}
