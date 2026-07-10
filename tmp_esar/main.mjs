import * as electron from 'electron/main';
import { writeFileSync } from 'fs';
const d = electron.default;
writeFileSync('C:/Users/Administrator/SalesMind/esar_test.log', JSON.stringify({
  keys: Object.keys(electron),
  propNames: Object.getOwnPropertyNames(d),
  hasApp: 'app' in d,
  appType: typeof d.app,
}));
if (d.app) { d.app.whenReady().then(() => d.app.quit()); }
