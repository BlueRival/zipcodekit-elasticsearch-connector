// A server with a certificate that it made itself, as a database on a developer's computer has.

import { execFileSync } from 'node:child_process';
import { once } from 'node:events';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { createServer } from 'node:https';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { z } from 'zod';

const addressSchema = z.object({ port: z.number() });

const OPTIONS =
  'req -x509 -newkey ec -pkeyopt ec_paramgen_curve:prime256v1 -nodes -days 1 -subj /CN=localhost -addext subjectAltName=DNS:localhost';

function makeCertificate(): { readonly key: string; readonly cert: string } {
  const folder = mkdtempSync(join(tmpdir(), 'zipcodekit-'));
  const [key, cert] = [join(folder, 'key.pem'), join(folder, 'cert.pem')];
  try {
    execFileSync(
      'openssl',
      [...OPTIONS.split(' '), '-keyout', key, '-out', cert],
      { stdio: 'ignore' },
    );
    return { key: readFileSync(key, 'utf8'), cert: readFileSync(cert, 'utf8') };
  } finally {
    rmSync(folder, { recursive: true });
  }
}

/** Runs the work with the address of the server. */
export async function withUntrustedServer(
  work: (url: string) => Promise<void>,
): Promise<void> {
  const server = createServer(makeCertificate(), (_, response) => {
    response.end('{}');
  }).listen(0);
  await once(server, 'listening');
  try {
    const { port } = addressSchema.parse(server.address());
    await work(`https://localhost:${String(port)}`);
  } finally {
    server.close();
  }
}
