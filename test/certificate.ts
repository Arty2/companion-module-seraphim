import { execFileSync } from 'node:child_process'
import { X509Certificate } from 'node:crypto'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

export interface TestCertificate {
	key: string
	cert: string
	/** As Seraphim shows it, in pairs with colons */
	fingerprint: string
}

/** A certificate like Seraphim's own: self-signed, ECDSA P-256 */
export function makeCertificate(): TestCertificate {
	const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'seraphim-cert-'))
	try {
		const [keyFile, certFile] = [path.join(dir, 'key.pem'), path.join(dir, 'cert.pem')]
		execFileSync(
			'openssl',
			[
				...['req', '-x509', '-newkey', 'ec', '-pkeyopt', 'ec_paramgen_curve:prime256v1', '-nodes'],
				...['-subj', '/CN=Seraphim Test', '-days', '2', '-keyout', keyFile, '-out', certFile],
			],
			{ stdio: 'pipe' },
		)
		const cert = fs.readFileSync(certFile, 'utf8')
		return { key: fs.readFileSync(keyFile, 'utf8'), cert, fingerprint: new X509Certificate(cert).fingerprint256 }
	} finally {
		fs.rmSync(dir, { recursive: true, force: true })
	}
}
