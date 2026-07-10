// ESM bridge: Electron 40 requires ESM to access the electron/main module.
import * as electron from 'electron/main'
import { createRequire } from 'module'
import { writeFileSync } from 'fs'

writeFileSync('C:/Users/Administrator/SalesMind/out/main/debug.log', JSON.stringify({
  keys: Object.keys(electron),
  hasApp: 'app' in electron,
  defaultKeys: electron.default ? Object.keys(electron.default) : null,
  defaultHasApp: electron.default ? 'app' in electron.default : false,
}, null, 2))

globalThis.__electronAPI = electron.default?.app ? electron.default : electron
const require = createRequire(import.meta.url)
require('./main.js')

