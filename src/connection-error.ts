// What the error of a connection is about. The driver gives every failed connection the same name,
// and only the message tells a server that is not there from one whose certificate Node.js refuses.

/** The name of an error, or `CertificateError` when Node.js refuses the certificate. */
export const nameOf = ({ name, message }: Readonly<Error>): string =>
  name === 'ConnectionError' && /certificate/iu.test(message)
    ? 'CertificateError'
    : name;
