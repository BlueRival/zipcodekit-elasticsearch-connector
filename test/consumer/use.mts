// The connector as a user of the built package sees it. It is type checked, never run.

import type { Connect } from 'zipcodekit';
import { connect } from '@zipcodekit/elasticsearch';

export const checked: Connect = connect;

export async function years(url: string): Promise<number | undefined> {
  const connector = await connect(url);
  const { points } = await connector.live();
  await connector.close();
  return points;
}
