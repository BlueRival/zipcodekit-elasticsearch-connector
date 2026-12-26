// What the connector remembers of an index, in the index itself. The loader and the client both
// read it.

import { z } from 'zod';
import { PARTS } from './shared/index.ts';

export const memorySchema = z
  .object({
    madeBy: z.literal('zipcodekit'),
    part: z.enum(PARTS),
    layout: z.int().min(1),
    year: z.int().nullable(),
    alias: z.string().optional(),
  })
  .readonly();
