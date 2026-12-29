// The indexes and how a record becomes a document. Each part has an alias, and the alias
// points at an index of one load. A load writes new indexes and moves the aliases to them, so
// a change of the documents or the mappings is a new LAYOUT, and the next load brings it.

import type { Batch, Part } from 'zipcodekit';
import type { Entry } from './database.ts';
import { type Names, usual } from './names.ts';

/** The version of what is described here. */
export const LAYOUT = 2;

/** The index in which a load notes that it is running. */
export const LOCK = 'zipcodekit-lock';

const KEYWORD = { type: 'keyword' } as const;
const AREAS = { landM2: { type: 'long' }, waterM2: { type: 'long' } } as const;

const FIELDS = {
  points: {
    zip: KEYWORD,
    lon: { type: 'double' },
    lat: { type: 'double' },
    ...AREAS,
    tags: KEYWORD,
    point: { type: 'geo_point' },
  },
  states: {
    zip: KEYWORD,
    state: KEYWORD,
    fips: KEYWORD,
    name: KEYWORD,
    ...AREAS,
  },
  counties: {
    zip: KEYWORD,
    county: KEYWORD,
    name: KEYWORD,
    state: KEYWORD,
    ...AREAS,
  },
  boundaries: { zip: KEYWORD, boundary: { type: 'geo_shape' } },
} as const;

/** What the connector remembers of an index, in the index itself. */
export interface Memory {
  readonly madeBy: 'zipcodekit';
  readonly part: Part;
  readonly layout: number;
  /** The year of the data, or null for an index that no load has filled. */
  readonly year: number | null;
  /** The alias that the index was made for, when the person chose it. */
  readonly alias?: string;
}

/** The mappings of an index of a part, with what the connector remembers of it. */
export const mappingsOf = (
  { tables }: Names,
  part: Part,
  year: number | null,
) => {
  const alias = tables[part];
  const memory: Memory = {
    madeBy: 'zipcodekit',
    part,
    layout: LAYOUT,
    year,
    ...(alias === usual(part) ? {} : { alias }),
  };
  return {
    _meta: { ...memory },
    dynamic: 'strict',
    properties: FIELDS[part],
  } as const;
};

/** The documents of the records of a batch, each with its id. */
export function entriesOf(batch: Batch): readonly Entry[] {
  if (batch.part === 'points') {
    return batch.records.map(record => ({
      id: record.zip,
      document: { ...record, point: { lon: record.lon, lat: record.lat } },
    }));
  }
  if (batch.part === 'boundaries') {
    return batch.records.map(({ zip, geometry }) => ({
      id: zip,
      document: { zip, boundary: geometry },
    }));
  }
  return batch.part === 'states'
    ? batch.records.map(record => ({
        id: `${record.zip}-${record.state}`,
        document: record,
      }))
    : batch.records.map(record => ({
        id: `${record.zip}-${record.county}`,
        document: record,
      }));
}
