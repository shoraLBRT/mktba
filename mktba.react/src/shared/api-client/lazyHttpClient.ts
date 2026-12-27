import type { AxiosInstance } from 'axios';
import { readerLocale } from '../../localization';
import { ApiError } from './apiError';

/** The part of an axios instance the app calls. */
export type HttpClient = Pick<AxiosInstance, 'get' | 'post' | 'put' | 'delete' | 'request'>;

/**
 * An HTTP client whose axios instance is loaded on the first request (#321). axios is about 15 KB
 * gzip, and a reader's first view of an article sends no request from the browser (the server
 * renders it with its data), so axios stays out of the article page's first load
 * (`npm run size`). Every call waits for the same instance; when its chunk cannot be loaded (the
 * reader went offline) the call fails as a network error would and the next call tries again.
 */
export const lazyHttpClient = (load: () => Promise<AxiosInstance>): HttpClient => {
  let instance: Promise<AxiosInstance> | null = null;
  const client = (): Promise<AxiosInstance> => {
    instance ??= load().catch(() => {
      instance = null;
      throw new ApiError(readerLocale().apiErrors.network);
    });
    return instance;
  };

  // The methods keep axios's own generic signatures, which cannot be spelled out for a forwarded call.
  const forward = <M extends keyof HttpClient>(method: M): HttpClient[M] =>
    ((...args: unknown[]) =>
      client().then((http) => (http[method] as (...rest: unknown[]) => Promise<unknown>)(...args))) as HttpClient[M];

  return {
    get: forward('get'),
    delete: forward('delete'),
    post: forward('post'),
    put: forward('put'),
    request: forward('request'),
  };
};
