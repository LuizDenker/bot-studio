export type ProviderErrorCode =
  | 'UPSTREAM_ERROR'
  | 'RATE_LIMITED'
  | 'QUOTA_EXCEEDED'
  | 'INVALID_FEED'
  | 'SSRF_BLOCKED'
  | 'TIMEOUT'
  | 'TOO_LARGE';

export class ProviderError extends Error {
  constructor(
    message: string,
    readonly code: ProviderErrorCode,
    readonly upstreamStatus?: number,
  ) {
    super(message);
    this.name = 'ProviderError';
  }
}

export function toProviderError(error: unknown, fallbackMessage: string): ProviderError {
  if (error instanceof ProviderError) return error;

  const candidate = error as {
    status?: number;
    response?: { status?: number; data?: { error?: { errors?: Array<{ reason?: string }> } } };
    message?: string;
    name?: string;
  };
  const status = candidate.status ?? candidate.response?.status;
  const reason = candidate.response?.data?.error?.errors?.[0]?.reason ?? candidate.message ?? '';
  const text = `${reason} ${candidate.message ?? ''}`.toLowerCase();

  if (status === 429 || text.includes('rate limit') || text.includes('too many requests')) {
    return new ProviderError('Limite de requisições excedido', 'RATE_LIMITED', status);
  }
  if (text.includes('quota') || (status === 403 && text.includes('exceeded'))) {
    return new ProviderError('Cota da API excedida', 'QUOTA_EXCEEDED', status);
  }
  if (candidate.name === 'AbortError' || text.includes('timeout')) {
    return new ProviderError('Tempo limite ao consultar a fonte', 'TIMEOUT', status);
  }
  return new ProviderError(fallbackMessage, 'UPSTREAM_ERROR', status);
}
