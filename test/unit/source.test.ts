// Reading page after page while a load switches the indexes, on a mock of the server.

import assert from 'node:assert/strict';
import { describe, it } from 'vitest';
import { findAll, type Server } from '../../src/source.ts';

const PAGE = 10_000;

const page = (index: string, length: number, first = 0): object => ({
  hits: {
    hits: Array.from({ length }, (_, place) => ({
      _index: index,
      _source: { zip: String(first + place).padStart(5, '0') },
    })),
  },
});

const removed = (): Error =>
  Object.assign(new Error('no such index'), { statusCode: 404 });

// A server that gives these answers one after the other, and what it was asked.
function answering(answers: readonly (object | Error)[]): {
  readonly server: Server;
  readonly asked: readonly string[];
} {
  const left = [...answers];
  const asked: string[] = [];
  return {
    asked,
    server: {
      mappings: async () => await Promise.resolve({}),
      async search(index, { after }) {
        asked.push(`${index} after ${after}`);
        const answer = left.shift() ?? {};
        return await (answer instanceof Error
          ? Promise.reject(answer)
          : Promise.resolve(answer));
      },
      close: async () => {
        await Promise.resolve();
      },
    },
  };
}

describe('an answer of more than one page', () => {
  it('comes from the index of its first page', async () => {
    const { server, asked } = answering([page('a', PAGE), page('a', 1, PAGE)]);
    assert.equal((await findAll(server, 'live', {})).length, PAGE + 1);
    assert.deepEqual(asked, ['live after ', 'a after 09999']);
  });

  it('starts again when a load removed that index', async () => {
    const { server, asked } = answering([
      page('a', PAGE),
      removed(),
      page('b', 2),
    ]);
    const found = await findAll(server, 'live', {});
    assert.deepEqual(
      found.map(({ index }) => index),
      ['b', 'b'],
    );
    assert.equal(asked.at(-1), 'live after ');
  });

  it('does not start again forever', async () => {
    const { server, asked } = answering(
      Array.from({ length: 20 }, (_, turn) =>
        turn % 2 === 0 ? page('a', PAGE) : removed(),
      ),
    );
    await assert.rejects(findAll(server, 'live', {}), { code: 'failed' });
    assert.equal(asked.length, 10);
  });
});
