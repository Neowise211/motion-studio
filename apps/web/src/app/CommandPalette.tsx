import { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react';
import {
  buildPaletteItems,
  filterPaletteItems,
  type PaletteCategory,
  type PaletteItem,
} from './paletteActions';
import './commandPalette.css';

const SWATCH_ROLES = ['bg', 'text', 'accent', 'highlight'] as const;

const CATEGORY_ORDER: readonly PaletteCategory[] = ['Actions', 'Brand Theme', 'Insert Template', 'Markers'];

function groupByCategory(items: readonly PaletteItem[]): [PaletteCategory, PaletteItem[]][] {
  const buckets = new Map<PaletteCategory, PaletteItem[]>();
  for (const item of items) {
    const list = buckets.get(item.category);
    if (list) list.push(item);
    else buckets.set(item.category, [item]);
  }
  return CATEGORY_ORDER.flatMap((category) => {
    const list = buckets.get(category);
    return list && list.length > 0 ? [[category, list] as [PaletteCategory, PaletteItem[]]] : [];
  });
}

export function CommandPalette() {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [activeIndex, setActiveIndex] = useState(0);
  const [items, setItems] = useState<PaletteItem[]>([]);
  const inputRef = useRef<HTMLInputElement>(null);
  const restoreFocusRef = useRef<HTMLElement | null>(null);
  const itemRefs = useRef(new Map<string, HTMLButtonElement>());
  const listboxId = useId();

  const closePalette = useCallback(() => {
    setOpen(false);
    setQuery('');
    setActiveIndex(0);
    const target = restoreFocusRef.current;
    restoreFocusRef.current = null;
    if (target?.isConnected) target.focus();
  }, []);

  const openPalette = useCallback(() => {
    restoreFocusRef.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    setItems(buildPaletteItems());
    setQuery('');
    setActiveIndex(0);
    setOpen(true);
  }, []);

  const filtered = useMemo(() => filterPaletteItems(items, query), [items, query]);
  const grouped = useMemo(() => groupByCategory(filtered), [filtered]);
  const ordered = useMemo(
    () => (query.trim() ? filtered : grouped.flatMap(([, list]) => list)),
    [filtered, grouped, query],
  );
  const safeIndex = ordered.length > 0 ? Math.min(activeIndex, ordered.length - 1) : -1;
  const activeItem = safeIndex >= 0 ? ordered[safeIndex] : undefined;

  useEffect(() => {
    function onWindowKeyDown(event: KeyboardEvent) {
      if (
        event.defaultPrevented ||
        event.isComposing ||
        event.altKey ||
        event.shiftKey ||
        !(event.metaKey || event.ctrlKey) ||
        event.key.toLowerCase() !== 'k'
      ) {
        return;
      }
      event.preventDefault();
      if (open) closePalette();
      else openPalette();
    }
    window.addEventListener('keydown', onWindowKeyDown);
    return () => window.removeEventListener('keydown', onWindowKeyDown);
  }, [open, openPalette, closePalette]);

  useEffect(() => {
    if (open) inputRef.current?.focus();
  }, [open]);

  useEffect(() => {
    if (!open || !activeItem) return;
    itemRefs.current.get(activeItem.id)?.scrollIntoView?.({ block: 'nearest' });
  }, [open, activeItem]);

  const execute = useCallback(
    (item: PaletteItem | undefined) => {
      if (!item || item.disabled) return;
      closePalette();
      void item.run();
    },
    [closePalette],
  );

  function renderOption(item: PaletteItem) {
    const index = ordered.indexOf(item);
    const selected = index === safeIndex;
    const optionId = `${listboxId}-${item.id}`;
    return (
      <button
        key={item.id}
        id={optionId}
        ref={(node) => {
          if (node) itemRefs.current.set(item.id, node);
          else itemRefs.current.delete(item.id);
        }}
        type="button"
        role="option"
        aria-selected={selected}
        aria-disabled={item.disabled || undefined}
        className="ms-cmdk-item"
        onMouseMove={() => {
          if (index >= 0 && index !== safeIndex) setActiveIndex(index);
        }}
        onClick={() => execute(item)}
      >
        <div className="ms-cmdk-item-copy">
          <span className="ms-cmdk-item-label">{item.label}</span>
          {item.description && <span className="ms-cmdk-item-desc">{item.description}</span>}
        </div>
        <div className="ms-cmdk-item-meta">
          {item.swatches && (
            <span className="ms-cmdk-swatches" aria-hidden="true">
              {item.swatches.map((hex, index) => (
                <span
                  key={`${item.id}-${SWATCH_ROLES[index] ?? hex}`}
                  className="ms-cmdk-swatch"
                  style={{ backgroundColor: hex }}
                />
              ))}
            </span>
          )}
          {item.shortcut && <kbd className="ms-cmdk-shortcut">{item.shortcut}</kbd>}
        </div>
      </button>
    );
  }

  return (
    <>
      <button
        type="button"
        className="ms-cmdk-trigger"
        aria-label="Open command palette"
        title="Command palette (Ctrl/⌘ K)"
        onClick={() => (open ? closePalette() : openPalette())}
      >
        <svg
          aria-hidden="true"
          width="14"
          height="14"
          viewBox="0 0 16 16"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.7"
          strokeLinecap="round"
        >
          <circle cx="7" cy="7" r="4.8" />
          <path d="M11 11l3 3" />
        </svg>
        <span>Commands</span>
        <kbd>⌘K</kbd>
      </button>
      {open && (
        <div className="ms-cmdk-backdrop">
          <button
            type="button"
            className="ms-cmdk-backdrop-dismiss"
            aria-label="Close command palette"
            tabIndex={-1}
            onClick={closePalette}
          />
          <div
            className="ms-cmdk-dialog"
            role="dialog"
            aria-modal="true"
            aria-label="Command palette"
            onKeyDown={(event) => {
              if (event.key === 'Escape') {
                event.preventDefault();
                event.stopPropagation();
                closePalette();
              } else if (event.key === 'ArrowDown') {
                event.preventDefault();
                if (ordered.length > 0) setActiveIndex((prev) => (prev + 1) % ordered.length);
              } else if (event.key === 'ArrowUp') {
                event.preventDefault();
                if (ordered.length > 0)
                  setActiveIndex((prev) => (prev - 1 + ordered.length) % ordered.length);
              } else if (event.key === 'Enter') {
                event.preventDefault();
                execute(activeItem);
              }
            }}
          >
            <div className="ms-cmdk-header">
              <svg
                className="ms-cmdk-icon"
                aria-hidden="true"
                width="16"
                height="16"
                viewBox="0 0 16 16"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.7"
                strokeLinecap="round"
              >
                <circle cx="7" cy="7" r="4.8" />
                <path d="M11 11l3 3" />
              </svg>
              <input
                ref={inputRef}
                type="text"
                role="combobox"
                aria-expanded="true"
                aria-autocomplete="list"
                aria-controls={listboxId}
                aria-activedescendant={activeItem ? `${listboxId}-${activeItem.id}` : undefined}
                aria-label="Search commands, templates, themes and markers"
                className="ms-cmdk-input"
                placeholder="Type a command, template, theme or marker…"
                value={query}
                onChange={(event) => {
                  setQuery(event.target.value);
                  setActiveIndex(0);
                }}
              />
              <kbd className="ms-cmdk-esc">Esc</kbd>
            </div>
            <div id={listboxId} role="listbox" aria-label="Command results" className="ms-cmdk-list">
              {ordered.length === 0 ? (
                <div className="ms-cmdk-empty" role="status">
                  No commands match “{query}”.
                </div>
              ) : query.trim() ? (
                ordered.map(renderOption)
              ) : (
                grouped.map(([category, list]) => (
                  <fieldset key={category} className="ms-cmdk-group">
                    <legend className="ms-cmdk-group-label">{category}</legend>
                    {list.map(renderOption)}
                  </fieldset>
                ))
              )}
            </div>
            <div className="ms-cmdk-footer" aria-hidden="true">
              <span>↑↓ Navigate · Enter Run · Esc Close</span>
              <span>{ordered.length} results</span>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
