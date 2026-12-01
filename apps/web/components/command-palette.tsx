'use client';

import { useQuery } from '@tanstack/react-query';
import { Bot, LayoutGrid, Loader2, Search, Sparkles, X } from 'lucide-react';
import { useRouter } from 'next/navigation';
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
  type ReactNode,
} from 'react';
import { ApiError, api } from '@/lib/api';
import {
  groupCommands,
  highlightParts,
  rankCommands,
  toCommandEntries,
  type CommandEntry,
  type CommandKind,
} from '@/lib/command-palette';

interface CommandPaletteContextValue {
  open: () => void;
}

const CommandPaletteContext = createContext<CommandPaletteContextValue | null>(null);

/** Abre a paleta de qualquer ponto da interface. */
export function useCommandPalette(): CommandPaletteContextValue {
  const context = useContext(CommandPaletteContext);
  if (!context) {
    throw new Error('useCommandPalette precisa estar dentro de CommandPaletteProvider');
  }
  return context;
}

/**
 * Atalho global `Ctrl/⌘ + K`. O provedor fica no layout para que a paleta
 * atravesse páginas sem remontar o estado de foco.
 */
export function CommandPaletteProvider({ children }: { children: ReactNode }) {
  const [isOpen, setIsOpen] = useState(false);
  const open = useCallback(() => setIsOpen(true), []);
  const close = useCallback(() => setIsOpen(false), []);

  useEffect(() => {
    function onKeyDown(event: KeyboardEvent) {
      if (event.defaultPrevented || event.altKey) return;
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'k') {
        event.preventDefault();
        setIsOpen((current) => !current);
        return;
      }
      if (event.key === 'Escape') {
        setIsOpen((current) => (current ? false : current));
      }
    }

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  return (
    <CommandPaletteContext.Provider value={{ open }}>
      {children}
      <CommandPaletteDialog open={isOpen} onClose={close} />
    </CommandPaletteContext.Provider>
  );
}

function CommandKindIcon({ kind }: { kind: CommandKind }) {
  const Icon = kind === 'page' ? LayoutGrid : kind === 'bot' ? Bot : Sparkles;
  return <Icon size={15} strokeWidth={1.8} aria-hidden="true" />;
}

function HighlightedText({ text, query }: { text: string; query: string }) {
  return (
    <>
      {highlightParts(text, query).map((part, index) =>
        part.match ? (
          <mark className="command-mark" key={`${part.text}-${index}`}>
            {part.text}
          </mark>
        ) : (
          <span key={`${part.text}-${index}`}>{part.text}</span>
        ),
      )}
    </>
  );
}

function CommandPaletteDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  const router = useRouter();
  const [query, setQuery] = useState('');
  const [active, setActive] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const previousFocus = useRef<Element | null>(null);

  const bots = useQuery({
    queryKey: ['bots'],
    queryFn: api.listBots,
    enabled: open,
    retry: false,
    staleTime: 30_000,
  });
  const presets = useQuery({
    queryKey: ['catalog', '', '', ''],
    queryFn: () => api.catalog(),
    enabled: open,
    staleTime: 60_000,
  });

  const entries = useMemo(
    () =>
      toCommandEntries({
        bots: bots.data?.bots ?? [],
        presets: presets.data?.presets ?? [],
      }),
    [bots.data, presets.data],
  );
  const ranked = useMemo(() => rankCommands(entries, query, 14), [entries, query]);
  const groups = useMemo(() => groupCommands(ranked), [ranked]);
  const flat = useMemo(() => groups.flatMap((group) => group.entries), [groups]);
  const positions = useMemo(
    () => new Map(flat.map((entry, index) => [entry.id, index])),
    [flat],
  );
  const activeEntry = flat[active];
  const activeId = activeEntry?.id;
  const isLoading = bots.isPending || presets.isPending;
  const botsUnauthorized = bots.error instanceof ApiError && bots.error.status === 401;
  const loadFailed =
    bots.isError &&
    presets.isError &&
    !(bots.error instanceof ApiError && bots.error.status === 401);

  useEffect(() => {
    if (!open) return;

    previousFocus.current = document.activeElement;
    setQuery('');
    setActive(0);
    const body = document.body;
    const previousOverflow = body.style.overflow;
    const previousPadding = body.style.paddingRight;
    const scrollbar = window.innerWidth - document.documentElement.clientWidth;
    body.style.overflow = 'hidden';
    if (scrollbar > 0) body.style.paddingRight = `${scrollbar}px`;
    const frame = window.requestAnimationFrame(() => inputRef.current?.focus());

    return () => {
      window.cancelAnimationFrame(frame);
      body.style.overflow = previousOverflow;
      body.style.paddingRight = previousPadding;
      const element = previousFocus.current;
      if (element instanceof HTMLElement && element.isConnected) element.focus();
    };
  }, [open]);

  useEffect(() => {
    setActive(0);
  }, [query]);

  useEffect(() => {
    setActive((current) => (current < flat.length ? current : 0));
  }, [flat.length]);

  useEffect(() => {
    if (!open || !activeId) return;
    document.getElementById(`command-option-${activeId}`)?.scrollIntoView({ block: 'nearest' });
  }, [activeId, open]);

  const select = useCallback(
    (entry: CommandEntry) => {
      onClose();
      router.push(entry.href);
    },
    [onClose, router],
  );

  function handleKeyDown(event: ReactKeyboardEvent<HTMLDivElement>) {
    if (event.key === 'Escape') {
      event.preventDefault();
      onClose();
      return;
    }

    if (event.key === 'Tab') {
      const focusables = panelRef.current?.querySelectorAll<HTMLElement>(
        'input, button:not([disabled]):not([tabindex="-1"])',
      );
      if (!focusables || focusables.length === 0) return;
      const first = focusables[0]!;
      const last = focusables[focusables.length - 1]!;
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
      return;
    }

    if (flat.length === 0) return;

    if (event.key === 'ArrowDown') {
      event.preventDefault();
      setActive((current) => (current + 1) % flat.length);
    } else if (event.key === 'ArrowUp') {
      event.preventDefault();
      setActive((current) => (current - 1 + flat.length) % flat.length);
    } else if (event.key === 'Home') {
      event.preventDefault();
      setActive(0);
    } else if (event.key === 'End') {
      event.preventDefault();
      setActive(flat.length - 1);
    } else if (event.key === 'Enter') {
      event.preventDefault();
      const entry = flat[active];
      if (entry) select(entry);
    }
  }

  if (!open) return null;

  const resultLabel = `${flat.length} ${flat.length === 1 ? 'resultado' : 'resultados'}`;

  return (
    <div
      className="command-overlay"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="command-title"
        className="command-panel"
        onKeyDown={handleKeyDown}
      >
        <h2 id="command-title" className="sr-only">
          Paleta de comandos
        </h2>

        <div className="command-search">
          <Search size={17} className="shrink-0 text-muted" aria-hidden="true" />
          <input
            ref={inputRef}
            type="text"
            role="combobox"
            aria-expanded="true"
            aria-controls="command-results"
            aria-autocomplete="list"
            aria-activedescendant={activeId ? `command-option-${activeId}` : undefined}
            aria-label="Buscar bots, modelos e páginas"
            placeholder="Buscar bots, modelos e páginas…"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            autoComplete="off"
            spellCheck={false}
          />
          <button type="button" className="command-close" onClick={onClose} aria-label="Fechar paleta">
            <X size={16} aria-hidden="true" />
          </button>
        </div>

        <div
          id="command-results"
          role="listbox"
          aria-label="Resultados da busca"
          className="command-list"
        >
          {loadFailed && (
            <p className="command-empty" role="status">
              Não foi possível carregar bots e modelos agora.
            </p>
          )}
          {!loadFailed && isLoading && flat.length === 0 && (
            <p className="command-empty" role="status">
              <Loader2 size={15} className="animate-spin motion-reduce:animate-none" aria-hidden="true" />
              lendo acervo…
            </p>
          )}
          {!loadFailed && !isLoading && flat.length === 0 && (
            <p className="command-empty">Nada encontrado para “{query}”.</p>
          )}

          {groups.map((group) => (
            <div
              key={group.kind}
              role="group"
              aria-labelledby={`command-group-${group.kind}`}
              className="command-group"
            >
              <p id={`command-group-${group.kind}`} className="command-group__label">
                {group.label}
              </p>
              {group.entries.map((entry) => {
                const index = positions.get(entry.id) ?? 0;
                return (
                  <button
                    key={entry.id}
                    id={`command-option-${entry.id}`}
                    type="button"
                    role="option"
                    tabIndex={-1}
                    aria-selected={index === active}
                    className="command-option"
                    onMouseDown={(event) => event.preventDefault()}
                    onMouseMove={() => {
                      if (index !== active) setActive(index);
                    }}
                    onClick={() => select(entry)}
                  >
                    <span className="command-option__icon">
                      <CommandKindIcon kind={entry.kind} />
                    </span>
                    <span className="command-option__body">
                      <span className="command-option__title">
                        <HighlightedText text={entry.title} query={query} />
                      </span>
                      <span className="command-option__subtitle">
                        <HighlightedText text={entry.subtitle} query={query} />
                      </span>
                    </span>
                  </button>
                );
              })}
            </div>
          ))}

          {botsUnauthorized && (
            <p className="command-note">Seus bots aparecem aqui depois de entrar na conta.</p>
          )}
        </div>

        <div className="command-footer" aria-hidden="true">
          <span>
            <kbd className="command-kbd">↑</kbd>
            <kbd className="command-kbd">↓</kbd> navegar
          </span>
          <span>
            <kbd className="command-kbd">↵</kbd> abrir
          </span>
          <span>
            <kbd className="command-kbd">esc</kbd> fechar
          </span>
        </div>

        <p className="sr-only" aria-live="polite">
          {resultLabel}
        </p>
      </div>
    </div>
  );
}
