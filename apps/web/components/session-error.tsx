'use client';

import { Button } from './ui/button';

interface SessionErrorProps {
  message: string;
  onRetry: () => void;
}

/** Falha ao verificar a sessão — distinta de "usuário não autenticado". */
export function SessionError({ message, onRetry }: SessionErrorProps) {
  return (
    <div
      role="alert"
      className="mx-auto flex max-w-xl flex-col items-start gap-3 border-l-2 border-danger py-4 pl-4"
    >
      <p className="font-mono text-xs uppercase tracking-widest text-danger">
        Não foi possível verificar a sessão
      </p>
      <p className="text-sm text-muted">{message}</p>
      <Button size="sm" variant="outline" onClick={onRetry}>
        Tentar novamente
      </Button>
    </div>
  );
}
