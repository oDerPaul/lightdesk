import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { DEFAULT_SECRET, defaultAuth } from '../server/auth.js';
import { parseSystem } from '../server/schema.js';
import { Store } from '../server/store.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const store = new Store(path.resolve(process.env.LIGHTDESK_DATA ?? path.join(root, 'data')));
const system = store.load('system', parseSystem, () => parseSystem());
await store.save('system', { ...system, auth: defaultAuth() });
console.log(`Edit-PIN ist wieder ${DEFAULT_SECRET}. LightDesk muss dafür beendet sein, danach neu starten.`);
