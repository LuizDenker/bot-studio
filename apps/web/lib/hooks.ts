'use client';

import { useQuery } from '@tanstack/react-query';
import { ApiError, api } from './api';

/** A sessão é considerada ativa quando `/bots` responde sem 401. */
export function useSession() {
  const query = useQuery({
    queryKey: ['session'],
    queryFn: async () => {
      await api.listBots();
      return { authenticated: true };
    },
    retry: false,
    staleTime: 30_000,
  });

  return {
    ...query,
    /** Somente 401 significa "sem sessão"; 5xx/timeout/rede são falhas de carregamento. */
    isUnauthorized: query.error instanceof ApiError && query.error.status === 401,
  };
}
