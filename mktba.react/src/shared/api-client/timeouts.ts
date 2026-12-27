/**
 * For requests that carry files or the whole site: the client's usual 10 seconds would cut off a
 * photo sent over a slow mobile network, or an import the server is still working on.
 */
export const TRANSFER_TIMEOUT_MS = 5 * 60 * 1000;
