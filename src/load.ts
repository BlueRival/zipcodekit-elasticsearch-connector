// One load. Records go into new indexes. The commit moves the aliases of all parts to them in
// one step and removes the old indexes with it: a reader sees the old data or the new data.

import { randomUUID } from 'node:crypto';
import type { Dataset, Load, Part } from 'zipcodekit';
import type { Server } from './database.ts';
import { entriesOf, live, mappingsOf } from './layout.ts';
import type { Lock } from './lock.ts';
import { look } from './structure.ts';

/** Removes what loads that did not end have left. */
export async function clear(server: Server): Promise<void> {
  const { found } = await look(server);
  for (const { index, isLive } of found) {
    if (!isLive) {
      await server.remove(index);
    }
  }
}

async function publish(
  server: Server,
  parts: readonly Part[],
  id: string,
): Promise<void> {
  const { found } = await look(server);
  const old = found.filter(one => one.isLive && parts.includes(one.part));
  await server.switchTo(
    new Map(parts.map(part => [live(part), `${live(part)}-${id}`])),
    old.map(({ index }) => index),
  );
}

/** Starts a load. The lock is released when it has ended either way. */
export async function startLoad(
  server: Server,
  { year, parts }: Dataset,
  lock: Lock,
): Promise<Load> {
  await clear(server);
  const id = randomUUID();
  for (const part of parts) {
    await server.create({
      index: `${live(part)}-${id}`,
      mappings: mappingsOf(part, year),
    });
  }
  return {
    async write(batch) {
      await server.write(`${live(batch.part)}-${id}`, entriesOf(batch));
    },
    async commit() {
      await lock.check();
      await publish(server, parts, id);
      await lock.release();
    },
    async rollback() {
      await clear(server);
      await lock.release();
    },
  };
}
