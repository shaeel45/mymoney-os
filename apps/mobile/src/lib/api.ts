export interface Tokens { accessToken: string; refreshToken: string }

/** The request may not have reached the server, or the server could not handle it now. Safe to retry. */
export class RetryableError extends Error {}
/** The session is over; the owner must sign in again. */
export class SessionError extends Error {}
/** The server understood and refused. Retrying the same request will not help. */
export class ApiError extends Error {
  constructor(readonly status: number, message: string) { super(message); }
}

export interface ApiDeps {
  getBaseUrl(): string;
  getTokens(): Tokens | null;
  saveTokens(tokens: Tokens): Promise<void>;
  onSessionExpired(): Promise<void>;
  fetch?: typeof fetch;
  timeoutMs?: number;
}

interface Options { body?: unknown; key?: string; auth?: boolean; timeoutMs?: number }

export function normalizeServerUrl(input: string, allowHttp: boolean): string {
  const url = input.trim().replace(/\/+$/, '').replace(/\/v1$/, '');
  if (/^https:\/\/[^\s/?#]+/.test(url) || (allowHttp && /^http:\/\/[^\s/?#]+/.test(url))) return url;
  throw new Error('Enter the server address, starting with https://');
}

export function createApiClient(deps: ApiDeps) {
  let refreshing: Promise<void> | null = null;

  async function send(method: string, path: string, options: Options, token?: string): Promise<Response> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), options.timeoutMs ?? deps.timeoutMs ?? 15_000);
    try {
      return await (deps.fetch ?? fetch)(`${deps.getBaseUrl()}/v1${path}`, {
        method,
        signal: controller.signal,
        headers: {
          ...(options.body !== undefined && { 'Content-Type': 'application/json' }),
          ...(options.key && { 'Idempotency-Key': options.key }),
          ...(token && { Authorization: `Bearer ${token}` }),
        },
        body: options.body === undefined ? undefined : JSON.stringify(options.body),
      });
    } catch {
      throw new RetryableError('Cannot reach the server');
    } finally {
      clearTimeout(timer);
    }
  }

  async function read<T>(response: Response): Promise<T> {
    if (response.status === 204) return undefined as T;
    if (response.status >= 500 || response.status === 429 || response.status === 408) {
      throw new RetryableError(response.status === 429 ? 'Too many attempts. Wait a minute.' : 'The server is not available');
    }
    const data = await response.json().catch(() => null);
    if (!response.ok) {
      const detail = data?.errors?.[0];
      const message = detail ? `${detail.path}: ${detail.message}` : data?.message;
      throw new ApiError(response.status, typeof message === 'string' ? message : `Request failed (${response.status})`);
    }
    if (data === null) throw new ApiError(response.status, 'This address is not a MyMoney server');
    return data as T;
  }

  /** Only one refresh runs at a time: a reused refresh token would end the whole session. */
  function refresh(): Promise<void> {
    refreshing ??= (async () => {
      const tokens = deps.getTokens();
      if (!tokens) throw new SessionError('Signed out');
      const response = await send('POST', '/auth/refresh', { body: { refreshToken: tokens.refreshToken } });
      if (response.status === 401) {
        await deps.onSessionExpired();
        throw new SessionError('Your session ended. Sign in again.');
      }
      await deps.saveTokens(await read<Tokens>(response));
    })().finally(() => { refreshing = null; });
    return refreshing;
  }

  return async function request<T>(method: string, path: string, options: Options = {}): Promise<T> {
    if (options.auth === false) return read<T>(await send(method, path, options));
    const used = deps.getTokens()?.accessToken;
    if (!used) throw new SessionError('Signed out');
    let response = await send(method, path, options, used);
    if (response.status === 401) {
      // Another request may already have refreshed while this one was in flight.
      if (deps.getTokens()?.accessToken === used) await refresh();
      response = await send(method, path, options, deps.getTokens()?.accessToken);
    }
    return read<T>(response);
  };
}
export type Request = ReturnType<typeof createApiClient>;
