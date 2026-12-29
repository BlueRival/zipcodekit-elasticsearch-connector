// A real run of the installed package: the command of zipcodekit finds the connector, and the
// connector loads a record into a real Elasticsearch in a container. Any difference ends the run
// with an error.
//
//   node .real/run.mjs   (test/real/install-package.sh puts it there)

import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { setTimeout } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import { connect } from '@zipcodekit/elasticsearch';
import { connect as connectLoader } from '@zipcodekit/elasticsearch/connector';

const here = import.meta.dirname;
// The zipcodekit that the connector uses.
const connectorFile = fileURLToPath(
  import.meta.resolve('@zipcodekit/elasticsearch'),
);
const command = join(
  dirname(createRequire(connectorFile).resolve('zipcodekit')),
  'main.js',
);
const docker = (...args) =>
  execFileSync('docker', args, { encoding: 'utf8' }).trim();

function plan(url) {
  const ran = spawnSync(
    process.execPath,
    [command, 'plan', '--to', 'elasticsearch', '--include', 'points'],
    {
      cwd: here,
      env: { PATH: process.env.PATH, ZIPCODEKIT_URL: url },
      encoding: 'utf8',
    },
  );
  return { status: ran.status, out: ran.stdout, error: ran.stderr };
}

async function planWhenReady(url) {
  for (let attempt = 0; attempt < 120; attempt += 1) {
    const ran = plan(url);
    if (ran.status === 0) {
      return ran;
    }
    await setTimeout(500);
  }
  return plan(url);
}

const id = docker(
  'run',
  '--detach',
  '--rm',
  '--env=discovery.type=single-node',
  '--env=xpack.security.enabled=false',
  '--env=ES_JAVA_OPTS=-Xms1g -Xmx1g',
  '--publish=127.0.0.1::9200',
  'docker.elastic.co/elasticsearch/elasticsearch:9.6.0',
);
try {
  const url = `http://${docker('port', id, '9200')}`;
  const planned = await planWhenReady(url);
  assert.equal(planned.error, '');
  assert.match(planned.out, /^PUT zipcodekit-points-empty$/mu);
  console.log('zipcodekit plan finds the installed connector');

  const connector = await connectLoader(url);
  await connector.prepare(['points']);
  const load = await connector.begin({ year: 2026, parts: ['points'] });
  const record = {
    zip: '80203',
    lon: -104.98,
    lat: 39.73,
    landM2: 1,
    waterM2: 0,
    tags: ['standard'],
  };
  await load.write({ part: 'points', records: [record] });
  await load.commit();
  assert.deepEqual(await connector.live(), { points: 2026 });
  await connector.close();
  assert.doesNotMatch(plan(url).out, /PUT/u);
  console.log('the installed connector loads a record');

  const client = await connect({ url });
  assert.deepEqual(await client.find('80203'), record);
  await assert.rejects(client.states('80203'), {
    code: 'not_loaded',
    message: /zipcodekit load --to elasticsearch/u,
  });
  await client.close();
  console.log('the installed client finds it');
} finally {
  docker('stop', id);
}
