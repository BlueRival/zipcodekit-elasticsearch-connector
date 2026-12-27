// The package as a user of the built package sees it. It is type checked, never run.

import type { Connect } from 'zipcodekit';
import { type Client, ClientError, connect } from '@zipcodekit/elasticsearch';
import { connect as connectLoader } from '@zipcodekit/elasticsearch/connector';

export const checked: Connect = connectLoader;

export async function zipsNear(url: string): Promise<readonly string[]> {
  const client: Client = await connect({ url });
  try {
    const found = await client.near({ lon: -104.98, lat: 39.74 }, 5);
    return found.map(({ zip }) => zip);
  } catch (caught) {
    if (caught instanceof ClientError && caught.code === 'not_loaded') {
      return [];
    }
    throw caught;
  } finally {
    await client.close();
  }
}
