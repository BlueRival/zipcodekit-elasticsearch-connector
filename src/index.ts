// The client: what an app imports. It needs nothing of zipcodekit, which only loads data; what
// zipcodekit uses is in connector.ts.

import { checkOptions, createClient, type OpenClient } from './shared/index.ts';
import { openSource } from './source.ts';

/** Connects to the ZIP codes in a Elasticsearch database. */
export const openClient: OpenClient = async options => {
  const checked = checkOptions(options);
  return await createClient({
    connector: 'elasticsearch',
    options: checked,
    source: openSource(checked),
  });
};

export {
  type Areas,
  type Client,
  ClientError,
  type ClientErrorCode,
  type ClientOptions,
  type Loaded,
  type MultiPolygon,
  type NearbyZip,
  type OpenClient,
  type Part,
  type Place,
  type Position,
  type Ring,
  type ZipCounty,
  type ZipPoint,
  type ZipState,
} from './shared/index.ts';
