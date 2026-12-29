// What the shared client asks of Elasticsearch. The driver keeps connections for many questions at
// once.

import { Client } from '@elastic/elasticsearch';
import { z } from 'zod';
import { nameOf } from './connection-error.ts';
import { memorySchema } from './memory.ts';
import { type Names, namesOf, usual } from './names.ts';
import {
  ClientError,
  type ClientErrorCode,
  type ClientOptions,
  multiPolygonSchema,
  type Part,
  PARTS,
  type Source,
  zipCountySchema,
  zipPointSchema,
  zipStateSchema,
} from './shared/index.ts';

const DENIED = [
  'denied',
  'Elasticsearch refuses the user or the password, or the user may not read the indexes. Its owner can grant read and view_index_metadata on them.',
] as const;
const UNREACHABLE = [
  'unreachable',
  'No Elasticsearch server answers at the address.',
] as const;

// By the name of the error, or by the status of the answer.
const MEANINGS: Readonly<Record<string, readonly [ClientErrorCode, string]>> = {
  ConnectionError: UNREACHABLE,
  CertificateError: [
    'unreachable',
    'The certificate of the Elasticsearch server is not one that this computer trusts. NODE_EXTRA_CA_CERTS can name the file of its certificate authority.',
  ],
  NoLivingConnectionsError: UNREACHABLE,
  TimeoutError: UNREACHABLE,
  ProductNotSupportedError: [
    'not_supported',
    'The server is not Elasticsearch. OpenSearch has a client of its own, @zipcodekit/opensearch.',
  ],
  401: DENIED,
  403: DENIED,
};

const NOT_FOUND = 404;

// An error that is not about an answer has no status.
const statusSchema = z.object({ statusCode: z.number().catch(0) });
const statusOf = (error: Error): number => statusSchema.parse(error).statusCode;

function explain(error: Error): Error {
  const meaning = MEANINGS[nameOf(error)] ?? MEANINGS[statusOf(error)];
  return meaning === undefined ? error : new ClientError(...meaning, error);
}

/** What to look for, and the ZIP code that the page starts after. */
interface Search {
  readonly query: object;
  readonly after: string;
}

export interface Server {
  mappings(index: readonly string[]): Promise<object>;
  search(index: string, search: Search): Promise<object>;
  close(): Promise<void>;
}

// Names of the server, as it spells them.
const IGNORE_UNAVAILABLE = 'ignore_unavailable';
const SEARCH_AFTER = 'search_after';
const GEO_DISTANCE = 'geo_distance';
const GEO_SHAPE = 'geo_shape';

// An answer has at most this many documents.
const PAGE = 10_000;

const bodyOf = ({ query, after }: Search) => ({
  size: PAGE,
  query,
  sort: 'zip',
  [SEARCH_AFTER]: [after],
});

// An alias that is not there is a part that is not loaded.
const ABSENT_IS_FINE = { [IGNORE_UNAVAILABLE]: true } as const;

const serverAt = (url: string): Server => {
  const client = new Client({ node: url });
  return {
    mappings: async index =>
      await client.indices.getMapping({ index: [...index], ...ABSENT_IS_FINE }),
    search: async (index, search) =>
      await client.search({ index, ...bodyOf(search) }),
    close: async () => {
      await client.close();
    },
  };
};

// The layouts of the indexes that the questions below read.
const NEEDS: Readonly<Record<Part, number>> = {
  points: 2,
  states: 1,
  counties: 1,
  boundaries: 1,
};

const ATTEMPTS = 5;

type Find = <Row extends z.ZodType>(
  row: Row,
  part: Part,
  query: object,
) => Promise<readonly z.output<Row>[]>;

const zipSchema = z.object({ zip: z.string() });

const pageSchema = z.object({
  hits: z.object({
    hits: z.array(
      z
        .object({ _index: z.string(), _source: zipSchema.loose() })
        .transform(({ _index: index, _source: document }) => ({
          index,
          document,
        })),
    ),
  }),
});

type Page = readonly Readonly<
  z.output<typeof pageSchema>['hits']['hits'][number]
>[];

/** Where a page starts. */
interface Start {
  readonly index: string;
  readonly after: string;
  readonly isFirst: boolean;
}

// A page, or nothing when a load removed the index that the first page came from.
async function pageAt(
  server: Server,
  query: object,
  { index, after, isFirst }: Start,
): Promise<Page | undefined> {
  const answer = await server
    .search(index, { query, after })
    .catch((caught: Error) => {
      if (!isFirst && statusOf(caught) === NOT_FOUND) {
        return undefined;
      }
      throw explain(caught);
    });
  return answer === undefined ? undefined : pageSchema.parse(answer).hits.hits;
}

async function allPages(
  server: Server,
  alias: string,
  query: object,
): Promise<Page | undefined> {
  const found: Page[number][] = [];
  for (;;) {
    const last = found.at(-1);
    const page = await pageAt(server, query, {
      index: last?.index ?? alias,
      after: last?.document.zip ?? '',
      isFirst: last === undefined,
    });
    if (page === undefined) {
      return undefined;
    }
    found.push(...page);
    if (page.length < PAGE) {
      return found;
    }
  }
}

/**
 * Every document that the query finds, page after page. The first page says which index is behind
 * the alias, and the others come from that index, so an answer is never half old and half new. A
 * load removes the old index: then the question starts again.
 */
export async function findAll(
  server: Server,
  alias: string,
  query: object,
): Promise<Page> {
  for (let attempt = 1; attempt <= ATTEMPTS; attempt += 1) {
    const found = await allPages(server, alias, query);
    if (found !== undefined) {
      return found;
    }
  }
  throw new ClientError(
    'failed',
    'New data arrived again and again while this question was read. Ask it again.',
  );
}

const findOn =
  (server: Server, { tables }: Names): Find =>
  async (row, part, query) =>
    z
      .array(row)
      .parse(
        (await findAll(server, tables[part], query)).map(
          ({ document }) => document,
        ),
      );

const METERS = 1000;
// This is more than what the shape of the earth can make a difference, and the client drops what
// is too far.
const MARGIN = 1.001;

const boundarySchema = z.object({ boundary: multiPolygonSchema });

async function zipsOf(
  rows: Promise<readonly z.output<typeof zipSchema>[]>,
): Promise<readonly string[]> {
  return (await rows).map(({ zip }) => zip);
}

type Reads = Omit<Source, 'needs' | 'loaded' | 'close'>;

const pointReads = (find: Find): Pick<Reads, 'points' | 'pointsNear'> => ({
  points: async zips =>
    await find(zipPointSchema, 'points', { terms: { zip: zips } }),
  pointsNear: async (point, kilometers) =>
    await find(zipPointSchema, 'points', {
      [GEO_DISTANCE]: {
        distance: `${String(kilometers * METERS * MARGIN)}m`,
        point,
      },
    }),
});

const regionReads = (
  find: Find,
): Pick<Reads, 'states' | 'inState' | 'counties' | 'inCounty'> => ({
  states: async zip => await find(zipStateSchema, 'states', { term: { zip } }),
  inState: async state =>
    await zipsOf(find(zipSchema, 'states', { term: { state } })),
  counties: async zip =>
    await find(zipCountySchema, 'counties', { term: { zip } }),
  inCounty: async county =>
    await zipsOf(find(zipSchema, 'counties', { term: { county } })),
});

const boundaryReads = (find: Find): Pick<Reads, 'containing' | 'boundary'> => ({
  containing: async ({ lon, lat }) =>
    await zipsOf(
      find(zipSchema, 'boundaries', {
        [GEO_SHAPE]: {
          boundary: {
            relation: 'intersects',
            shape: { type: 'Point', coordinates: [lon, lat] },
          },
        },
      }),
    ),
  async boundary(zip) {
    const [found] = await find(boundarySchema, 'boundaries', { term: { zip } });
    return found?.boundary;
  },
});

// Nothing for an index that this tool did not make.
const mappingsSchema = z.record(
  z.string(),
  z.object({
    mappings: z.object({ _meta: memorySchema.optional().catch(undefined) }),
  }),
);

async function loadedOn(
  server: Server,
  { tables }: Names,
): ReturnType<Source['loaded']> {
  const answer = await server
    .mappings(Object.values(tables))
    .catch((caught: Error) => {
      throw explain(caught);
    });
  const memories = Object.values(mappingsSchema.parse(answer)).flatMap(
    ({ mappings: { _meta: memory } }) => memory ?? [],
  );
  return Object.fromEntries(
    PARTS.flatMap(part => {
      const memory = memories.find(
        one => one.part === part && (one.alias ?? usual(part)) === tables[part],
      );
      return typeof memory?.year === 'number'
        ? [[part, { layout: memory.layout, year: memory.year }]]
        : [];
    }),
  );
}

/** Makes the driver ready. It connects at the first question. */
export function openSource({ url, ...rest }: ClientOptions): Source {
  const names = namesOf(rest);
  const server = serverAt(url);
  const find = findOn(server, names);
  return {
    needs: NEEDS,
    loaded: async () => await loadedOn(server, names),
    ...pointReads(find),
    ...regionReads(find),
    ...boundaryReads(find),
    close: async () => {
      await server.close();
    },
  };
}
