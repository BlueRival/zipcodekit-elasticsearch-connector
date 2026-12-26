// The names that people search, from what the person chose.

import type { Destination } from 'zipcodekit';
import { ClientError, type Part } from './shared/index.ts';

export interface Names {
  /** The alias of each part. The index behind it has the alias at the start of its name. */
  readonly tables: Readonly<Record<Part, string>>;
}

const refuse = (message: string): never => {
  throw new ClientError('not_supported', message);
};

/** The alias of a part when the person chose none. */
export const usual = (part: Part): string => `zipcodekit-${part}`;

export function namesOf({
  database,
  schema,
  tables: chosen = {},
}: Destination): Names {
  if (database !== undefined || schema !== undefined) {
    refuse(
      'Elasticsearch has no databases and no schemas. Leave both out, and name the indexes instead.',
    );
  }
  const bad = Object.values(chosen).filter(
    name => !/^[a-z]/u.test(name) || name !== name.toLowerCase(),
  );
  if (bad.length > 0) {
    refuse(
      `Elasticsearch does not take the name ${bad.join(', ')}. A name there has no capital letters, and starts with a letter.`,
    );
  }
  return {
    tables: {
      points: usual('points'),
      states: usual('states'),
      counties: usual('counties'),
      boundaries: usual('boundaries'),
      ...chosen,
    },
  };
}
