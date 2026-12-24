// What is in the database, and what is missing there.

import { z } from 'zod';
import { ConnectorError, type Part, PARTS } from 'zipcodekit';
import type { NewIndex, Server } from './database.ts';
import { LAYOUT, live, LOCK, mappingsOf } from './layout.ts';

const memorySchema = z.object({
  madeBy: z.literal('zipcodekit'),
  part: z.enum(PARTS),
  layout: z.int().min(1),
  year: z.int().nullable(),
});

/** An index of the tool: what it remembers, and whether the alias points at it. */
export interface Found extends Readonly<z.output<typeof memorySchema>> {
  readonly index: string;
  readonly isLive: boolean;
}

const foundSchema = z
  .record(
    z.string(),
    z.object({
      aliases: z.record(z.string(), z.looseObject({})).default({}),
      // Nothing for an index that this tool did not make.
      mappings: z.object({ _meta: memorySchema.optional().catch(undefined) }),
    }),
  )
  .transform(found => Object.entries(found));

/** All indexes that this tool made, and whether there is a place for the lock. */
export async function look(
  server: Server,
): Promise<{ readonly found: readonly Found[]; readonly hasLock: boolean }> {
  const all = foundSchema.parse(await server.indexes());
  const names = new Set(PARTS.map(part => live(part)));
  const found = all.flatMap(([index, { aliases, mappings }]) => {
    const own = [index, ...Object.keys(aliases)].filter(name =>
      names.has(name),
    );
    const { _meta: memory } = mappings;
    if (memory === undefined && own[0] !== undefined) {
      throw new ConnectorError(
        'name_taken',
        `The name ${own[0]} belongs to an index that this tool did not make. Rename it.`,
      );
    }
    return memory === undefined
      ? []
      : [{ ...memory, index, isLive: own.length > 0 }];
  });
  if (found.some(({ layout }) => layout > LAYOUT)) {
    throw new ConnectorError(
      'newer_layout',
      'A newer version of @zipcodekit/elasticsearch made these indexes. Update @zipcodekit/elasticsearch.',
    );
  }
  return { found, hasLock: all.some(([index]) => index === LOCK) };
}

const LOCK_STEP: NewIndex = {
  index: LOCK,
  mappings: {
    dynamic: 'strict',
    properties: { owner: { type: 'keyword' }, until: { type: 'long' } },
  },
};

/** The indexes that are left to make before these parts can be loaded. */
export async function missingSteps(
  server: Server,
  parts: readonly Part[],
): Promise<readonly NewIndex[]> {
  const { found, hasLock } = await look(server);
  return [
    ...(hasLock ? [] : [LOCK_STEP]),
    ...parts
      .filter(part => !found.some(one => one.isLive && one.part === part))
      .map(part => ({
        index: `${live(part)}-empty`,
        aliases: { [live(part)]: {} },
        mappings: mappingsOf(part, null),
      })),
  ];
}

/** The same step, as a person types it in the console of Kibana. */
export const inConsole = ({ index, ...body }: NewIndex): string =>
  `PUT ${index}\n${JSON.stringify(body)}`;

/** The year of the data of each part that has data. */
export async function liveYears(
  server: Server,
): Promise<Readonly<Partial<Record<Part, number>>>> {
  const { found } = await look(server);
  return Object.fromEntries(
    found.flatMap(({ isLive, part, year }) =>
      isLive && year !== null ? [[part, year]] : [],
    ),
  );
}
