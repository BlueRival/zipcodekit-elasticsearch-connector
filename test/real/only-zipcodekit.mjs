// Changes a package.json and its lock file: of the development packages, only zipcodekit stays,
// so that npm ci installs it next to the package, at the version and with the hash in the lock.
//
//   node test/real/only-zipcodekit.mjs <folder>

import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const [, , folder] = process.argv;

function change(name, edit) {
  const file = join(folder, name);
  const content = JSON.parse(readFileSync(file, 'utf8'));
  const description = edit(content);
  description.devDependencies = {
    zipcodekit: description.devDependencies.zipcodekit,
  };
  writeFileSync(file, JSON.stringify(content));
}

change('package.json', content => content);
change('package-lock.json', content => content.packages['']);
