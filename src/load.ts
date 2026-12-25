// One load. Records go into new indexes. The commit moves the aliases of all parts to them in
// one step and removes the old indexes with it: a reader sees the old data or the new data.

import { randomUUID } from 'node:crypto';
import type { Dataset, Load, Part } from 'zipcodekit';
import { entriesOf, mappingsOf } from './layout.ts';
import type { Lock } from './lock.ts';
import { look, type Place } from './structure.ts';

/** Removes what loads that did not end have left. */
export async function clear(place: Place): Promise<void> {
  const { found } = await look(place);
  for (const { index, isLive } of found) {
    if (!isLive) {
      await place.server.remove(index);
    }
  }
}

async function publish(
  place: Place,
  parts: readonly Part[],
  id: string,
): Promise<void> {
  const { server, names } = place;
  const { found } = await look(place);
  const old = found.filter(one => one.isLive && parts.includes(one.part));
  await server.switchTo(
    new Map(
      parts.map(part => [names.tables[part], `${names.tables[part]}-${id}`]),
    ),
    old.map(({ index }) => index),
  );
}

/** Starts a load. The lock is released when it has ended either way. */
export async function startLoad(
  place: Place,
  { year, parts }: Dataset,
  lock: Lock,
): Promise<Load> {
  await clear(place);
  const { server, names } = place;
  const id = randomUUID();
  for (const part of parts) {
    await server.create({
      index: `${names.tables[part]}-${id}`,
      mappings: mappingsOf(names, part, year),
    });
  }
  return {
    async write(batch) {
      await server.write(`${names.tables[batch.part]}-${id}`, entriesOf(batch));
    },
    async commit() {
      await lock.check();
      await publish(place, parts, id);
      await lock.release();
    },
    async rollback() {
      await clear(place);
      await lock.release();
    },
  };
}
