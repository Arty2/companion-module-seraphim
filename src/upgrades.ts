import type { CompanionStaticUpgradeScript } from '@companion-module/base'
import type { ModuleConfig } from './config.js'

/** Once one has been released it can't be removed */
export const UpgradeScripts: CompanionStaticUpgradeScript<ModuleConfig>[] = []
