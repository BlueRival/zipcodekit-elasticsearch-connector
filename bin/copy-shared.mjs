// Copies the client that every @zipcodekit/<database> package shares into this one: the code
// to src/shared, its tests to test/shared. They come from the commit of
// https://github.com/BlueRival/zipcodekit-client that package.json names, are not committed
// here, and are never edited here.

import { cpSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));
const from = join(root, 'node_modules', '@zipcodekit', 'client');

for (const folder of [join('src', 'shared'), join('test', 'shared')]) {
  rmSync(join(root, folder), { recursive: true, force: true });
  cpSync(join(from, folder), join(root, folder), { recursive: true });
}
