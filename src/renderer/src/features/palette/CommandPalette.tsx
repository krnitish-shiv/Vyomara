import { useEffect, useMemo, useRef, useState } from 'react';
import type { KeyboardEvent } from 'react';
import { rankCommands, type PaletteCommand } from './palette.ts';
import './palette.css';

/**
 * The command palette (⌘K / Ctrl+K, code-organisation §5.3): type to jump to
 * a twin, an action, a panel, a saved conversation or a memory. Arrow keys
 * move, Enter runs, Escape closes and puts focus back where it was.
 * `commands` are built by the app; `load` adds conversations and memories
 * when the palette opens.
 */
export function CommandPalette({
  commands,
  load,
  onClose,
}: {
  readonly commands: readonly PaletteCommand[];
  readonly load?: () => Promise<readonly PaletteCommand[]>;
  readonly onClose: () => void;
}) {
  const [query, setQuery] = useState('');
  const [active, setActive] = useState(0);
  const [loaded, setLoaded] = useState<readonly PaletteCommand[]>([]);
  const input = useRef<HTMLInputElement>(null);
  const list = useRef<HTMLUListElement>(null);
  const returnFocus = useRef<Element | null>(document.activeElement);

  useEffect(() => {
    input.current?.focus();
    let live = true;
    load?.().then(extra => { if (live) setLoaded(extra); }).catch(() => { /* the palette still works without them */ });
    return () => {
      live = false;
      if (returnFocus.current instanceof HTMLElement) returnFocus.current.focus();
    };
  }, []);

  const results = useMemo(() => rankCommands(query, [...commands, ...loaded]), [query, commands, loaded]);
  const current = results[Math.min(active, results.length - 1)];

  useEffect(() => {
    list.current?.querySelector('[aria-selected="true"]')?.scrollIntoView({ block: 'nearest' });
  }, [active, results]);

  function run(command: PaletteCommand | undefined): void {
    if (!command) return;
    // Focus goes wherever the command sends it, not back to the old element.
    returnFocus.current = null;
    onClose();
    command.run();
  }

  function onKeyDown(event: KeyboardEvent<HTMLInputElement>): void {
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault();
      const step = event.key === 'ArrowDown' ? 1 : -1;
      setActive(index => (results.length === 0 ? 0 : (Math.min(index, results.length - 1) + step + results.length) % results.length));
    } else if (event.key === 'Enter') {
      event.preventDefault();
      run(current);
    } else if (event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      onClose();
    }
  }

  let lastGroup = '';
  return (
    <div className="palette-backdrop" onMouseDown={event => { if (event.target === event.currentTarget) onClose(); }}>
      <div className="palette" role="dialog" aria-modal="true" aria-label="Command palette">
        <input
          ref={input}
          className="palette-input"
          type="text"
          role="combobox"
          aria-expanded="true"
          aria-controls="palette-results"
          aria-activedescendant={current ? `palette-${current.id}` : undefined}
          aria-label="Search twins, actions, panels, conversations and memories"
          placeholder="Jump to a twin, conversation, memory or setting…"
          value={query}
          onChange={event => { setQuery(event.target.value); setActive(0); }}
          onKeyDown={onKeyDown}
        />
        <ul id="palette-results" ref={list} className="palette-results" role="listbox" aria-label="Results">
          {results.length === 0 && <li className="palette-empty" role="presentation">Nothing matches “{query}”.</li>}
          {results.map((command, index) => {
            const heading = command.group !== lastGroup ? command.group : undefined;
            lastGroup = command.group;
            const selected = command === current;
            return [
              heading && <li key={`group-${heading}-${index}`} className="palette-group" role="presentation">{heading}</li>,
              <li
                key={command.id}
                id={`palette-${command.id}`}
                role="option"
                aria-selected={selected}
                className={`palette-option${selected ? ' palette-option-active' : ''}`}
                onMouseMove={() => setActive(index)}
                onMouseDown={event => { event.preventDefault(); run(command); }}
              >
                <span className="palette-label">{command.label}</span>
                {command.hint && <span className="palette-hint">{command.hint}</span>}
              </li>,
            ];
          })}
        </ul>
        <p className="palette-footer" aria-hidden="true">↑↓ move · Enter open · Esc close</p>
      </div>
    </div>
  );
}
