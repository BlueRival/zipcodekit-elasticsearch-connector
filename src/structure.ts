// What is in the database, and what is missing there.

import { z } from 'zod';
import { ConnectorError, type Part, PARTS } from 'zipcodekit';
import type { NewIndex, Server } from './database.ts';
import { LAYOUT, LOCK, mappingsOf } from './layout.ts';
import { type Names, usual } from './names.ts';

const memorySchema = z
  .object({
    madeBy: z.literal('zipcodekit'),
    part: z.enum(PARTS),
    layout: z.int().min(1),
    year: z.int().nullable(),
    alias: z.string().optional(),
  })
  .readonly();

/** An index of the tool: what it remembers, and whether the alias points at it. */
export interface Found extends Readonly<z.output<typeof memorySchema>> {
  readonly index: string;
  readonly isLive: boolean;
}

const describedSchema = z
  .object({
    aliases: z
      .record(z.string(), z.looseObject({}).readonly())
      .readonly()
      .default({}),
    // Nothing for an index that this tool did not make.
    mappings: z
      .object({ _meta: memorySchema.optional().catch(undefined) })
      .readonly(),
  })
  .readonly();

const foundSchema = z.record(z.string(), describedSchema);

/** A server, and the names of our aliases on it. */
export interface Place {
  readonly server: Server;
  readonly names: Names;
}

// What an index is for these names: nothing when it is of another person, or of other names.
function recognize(
  index: string,
  { aliases, mappings }: z.output<typeof describedSchema>,
  tables: Names['tables'],
): readonly Found[] {
  const { _meta: memory } = mappings;
  const own = [index, ...Object.keys(aliases)].filter(name =>
    Object.values(tables).includes(name),
  );
  const isOurs =
    memory !== undefined &&
    tables[memory.part] === (memory.alias ?? usual(memory.part));
  if (!isOurs && own[0] !== undefined) {
    throw new ConnectorError(
      'name_taken',
      `The name ${own[0]} belongs to an index that this tool did not make for this part. Rename it, or choose another name with --tables.`,
    );
  }
  return isOurs ? [{ ...memory, index, isLive: own.length > 0 }] : [];
}

/**
 * The indexes that this tool made for these names, and whether there is a place for the lock.
 * Those that it made for other names are not in the list: they are other data.
 */
export async function look({ server, names: { tables } }: Place): Promise<{
  readonly found: readonly Found[];
  readonly hasLock: boolean;
}> {
  const all = Object.entries(
    foundSchema.parse(await server.indexes(Object.values(tables))),
  );
  const found = all.flatMap(([index, one]) => recognize(index, one, tables));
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
  place: Place,
  parts: readonly Part[],
): Promise<readonly NewIndex[]> {
  const { found, hasLock } = await look(place);
  const { tables } = place.names;
  return [
    ...(hasLock ? [] : [LOCK_STEP]),
    ...parts
      .filter(part => !found.some(one => one.isLive && one.part === part))
      .map(part => ({
        index: `${tables[part]}-empty`,
        aliases: { [tables[part]]: {} },
        mappings: mappingsOf(place.names, part, null),
      })),
  ];
}

/** The same step, as a person types it in the console of Kibana. */
export const inConsole = ({ index, ...body }: NewIndex): string =>
  `PUT ${index}\n${JSON.stringify(body)}`;

/** The year of the data of each part that has data. */
export async function liveYears(
  place: Place,
): Promise<Readonly<Partial<Record<Part, number>>>> {
  const { found } = await look(place);
  return Object.fromEntries(
    found.flatMap(({ isLive, part, year }) =>
      isLive && year !== null ? [[part, year]] : [],
    ),
  );
}
