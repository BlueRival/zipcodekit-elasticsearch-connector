// The connection, and what its failures mean.

import { Client } from '@elastic/elasticsearch';
import { z } from 'zod';
import { ConnectorError, type ConnectorErrorCode } from 'zipcodekit';
import { nameOf } from './connection-error.ts';

const DENIED = [
  'denied',
  'Elasticsearch refuses the user or the password in ZIPCODEKIT_URL, or the user may not do this.',
] as const;
const UNREACHABLE = [
  'unreachable',
  'No Elasticsearch server answers at the address in ZIPCODEKIT_URL.',
] as const;
const NOT_SUPPORTED = [
  'not_supported',
  'The server is not Elasticsearch 9. This connector needs Elasticsearch 9; OpenSearch has a connector of its own.',
] as const;

// By the name of the error, or by the status of the answer.
const MEANINGS: Readonly<
  Record<string, readonly [ConnectorErrorCode, string]>
> = {
  ConnectionError: UNREACHABLE,
  CertificateError: [
    'unreachable',
    'The certificate of the Elasticsearch server is not one that this computer trusts. NODE_EXTRA_CA_CERTS can name the file of its certificate authority.',
  ],
  NoLivingConnectionsError: UNREACHABLE,
  TimeoutError: UNREACHABLE,
  ProductNotSupportedError: NOT_SUPPORTED,
  401: DENIED,
  403: DENIED,
};

const statusSchema = z.object({ statusCode: z.number() });

// The status of the answer that an error is about, or 0.
const statusOf = (error: Error): number =>
  statusSchema.safeParse(error).data?.statusCode ?? 0;

// Runs a request, and explains its failure in the words of the interface.
async function request<Result>(work: Promise<Result>): Promise<Result> {
  return await work.catch((error: Error) => {
    const meaning = MEANINGS[nameOf(error)] ?? MEANINGS[statusOf(error)];
    throw meaning === undefined ? error : new ConnectorError(...meaning, error);
  });
}

/** An index to make. */
export interface NewIndex {
  readonly index: string;
  readonly aliases?: Readonly<Record<string, object>>;
  readonly mappings: object;
}

/** A document, with its id. */
export interface Entry {
  readonly id: string;
  readonly document: object;
}

/** A script that changes one document. */
export interface Change {
  readonly index: string;
  readonly id: string;
  readonly script: {
    readonly source: string;
    readonly params: Readonly<Record<string, string | number>>;
  };
  readonly orNew?: boolean;
}

/** An alias, the index it goes to, and the indexes it leaves. */
export interface Move {
  readonly alias: string;
  readonly index: string;
  readonly old: readonly string[];
}

/** What the connector asks of the server. */
export interface Server {
  /**
   * The indexes whose name or alias starts with one of these, and those of the tool itself, as
   * the server describes them.
   */
  indexes(names: readonly string[]): Promise<object>;
  create(index: NewIndex): Promise<void>;
  remove(index: string): Promise<void>;
  /** Writes the documents. Fails when the server refuses one of them. */
  write(index: string, entries: readonly Entry[]): Promise<void>;
  /** In one step: points each alias at its index, and at no other. */
  switchTo(moves: readonly Move[]): Promise<void>;
  /**
   * Runs the script on a document. Gives whether it changed: not when the script says so, and
   * not when there is no such document, unless `orNew` lets the script make it.
   */
  change(change: Change): Promise<boolean>;
  close(): Promise<void>;
}

const NOT_FOUND = 404;

// A name of Elasticsearch, as it spells it.
const SCRIPTED_UPSERT = 'scripted_upsert';

const bulkSchema = z.object({
  items: z.array(
    z.object({
      index: z.object({
        _id: z.string(),
        error: z.object({ reason: z.string() }).optional(),
      }),
    }),
  ),
});

const operationsOf = (index: string, entries: readonly Entry[]): object[] =>
  entries.flatMap(({ id, document }) => [
    { index: { _index: index, _id: id } },
    document,
  ]);

function refuseFailed(answer: object): void {
  const failed = bulkSchema
    .parse(answer)
    .items.flatMap(({ index: { _id: id, error } }) =>
      error === undefined ? [] : [`${id}: ${error.reason}`],
    );
  if (failed.length > 0) {
    throw new Error(`Elasticsearch refuses ${failed.join('\n')}`);
  }
}

const actionsOf = (moves: readonly Move[]): object[] =>
  moves.flatMap(({ alias, index, old }) => [
    { add: { index, alias } },
    ...old.map(left => ({ remove: { index: left, alias } })),
  ]);

const CHANGED = new Set(['created', 'updated', 'deleted']);

const updateOf = ({ orNew = false, ...change }: Change) => ({
  ...change,
  ...(orNew ? { upsert: {} } : {}),
  [SCRIPTED_UPSERT]: orNew,
});

const done = async (work: Promise<object>): Promise<void> => {
  await request(work);
};

async function connectTo(url: string): Promise<Client> {
  const client = new Client({ node: url, requestTimeout: 120_000 });
  const { version } = await request(client.info());
  if (!version.number.startsWith('9.')) {
    throw new ConnectorError(...NOT_SUPPORTED);
  }
  return client;
}

const patternsOf = (names: readonly string[]): string[] =>
  ['zipcodekit-', ...names].map(name => `${name}*`);

/** Connects to the server at the address. */
export async function openServer(url: string): Promise<Server> {
  const client = await connectTo(url);
  const { indices } = client;
  return {
    indexes: async names =>
      await request(indices.get({ index: patternsOf(names) })),
    create: async index => {
      await done(indices.create(index));
    },
    remove: async index => {
      await done(indices.delete({ index }));
    },
    write: async (index, entries) => {
      const operations = operationsOf(index, entries);
      refuseFailed(await request(client.bulk({ operations })));
    },
    switchTo: async moves => {
      await done(indices.refresh({ index: moves.map(({ index }) => index) }));
      await done(indices.updateAliases({ actions: actionsOf(moves) }));
    },
    change: async change => {
      const work = client.update(updateOf(change), { ignore: [NOT_FOUND] });
      return CHANGED.has((await request(work)).result);
    },
    close: async () => {
      await client.close();
    },
  };
}
