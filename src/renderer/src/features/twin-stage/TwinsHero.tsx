/**
 * The twins' portraits. `TwinsHero` is the top of the welcome page: Vyom and
 * Vyomara side by side, each with its name; clicking one picks that twin. `TopbarTwins` is the chat header: the same twins, small, beside the
 * orb, the active one lit and the speaking one brighter.
 */
import { useEffect, useRef, useState, type ReactNode } from 'react';
import type { PersonaId } from '../../../../core/persona.ts';
import { portraitFor, TwinPortrait, type PortraitState } from './TwinPortrait.tsx';
import './twins.css';
import { heroBustSize } from './stage-state.ts';

const TWINS: readonly { readonly id: PersonaId; readonly name: string }[] = [
  { id: 'vyom', name: 'Vyom' },
  { id: 'vyomara', name: 'Vyomara' },
];

function stateOf(twin: PersonaId, active: PersonaId, speaking: boolean): PortraitState {
  if (twin !== active) return 'dim';
  return speaking ? 'speaking' : 'active';
}

export function TwinsHero(props: {
  readonly active: PersonaId;
  readonly speaking: boolean;
  readonly disabled: boolean;
  readonly onChoose: (twin: PersonaId) => void;
}) {
  const container = useRef<HTMLDivElement>(null);
  const hasArtwork = TWINS.every(option => portraitFor(option.id) !== undefined);
  const [size, setSize] = useState(0);
  const [span, setSpan] = useState(0);
  useEffect(() => {
    const element = container.current;
    const card = element?.parentElement;
    const list = card?.closest('.message-list');
    if (!element || !card || !list) return;
    // The twins sit out of flow in the empty space above the intro; measure that space. The card can move
    // without resizing (a banner closes, fonts load), so a slow re-check backs up the resize observer.
    const measure = (): void => {
      setSize(heroBustSize(card.getBoundingClientRect().top - list.getBoundingClientRect().top));
      // The twins stand over the two ends of the kicker line ("YOUR PERSONAL AI ASSISTANT").
      const kicker = card.querySelector('.welcome-kicker');
      if (kicker) {
        const range = document.createRange();
        range.selectNodeContents(kicker);
        setSpan(Math.round(range.getBoundingClientRect().width));
      }
    };
    const observer = new ResizeObserver(measure);
    observer.observe(list);
    observer.observe(card);
    const timer = window.setInterval(measure, 500);
    window.addEventListener('resize', measure);
    measure();
    return () => {
      observer.disconnect();
      window.clearInterval(timer);
      window.removeEventListener('resize', measure);
    };
  }, []);
  return (
    <div
      className="twins-hero"
      ref={container}
      role="group"
      aria-label="Your AI twins"
      hidden={size === 0 || !hasArtwork}
      style={span > 0 ? { width: span + size } : undefined}
    >
      {size > 0 && hasArtwork && TWINS.map(option => (
        <button
          key={option.id}
          type="button"
          className={`twins-hero-twin twins-hero-twin-${option.id}`}
          aria-pressed={props.active === option.id}
          aria-label={`${option.name}${props.active === option.id ? ' (talking to you)' : ''}`}
          disabled={props.disabled}
          onClick={() => props.onChoose(option.id)}
        >
          <TwinPortrait twin={option.id} size={size} state={stateOf(option.id, props.active, props.speaking)} />
          <span className="twins-hero-label">{option.name}</span>
        </button>
      ))}
    </div>
  );
}

export function TopbarTwins(props: {
  readonly active: PersonaId;
  readonly speaking: boolean;
  readonly disabled: boolean;
  readonly onChoose: (twin: PersonaId) => void;
  readonly orb: ReactNode;
}) {
  if (!TWINS.every(option => portraitFor(option.id) !== undefined)) return <>{props.orb}</>;
  const side = (option: (typeof TWINS)[number]) => (
    <button
      type="button"
      className={`topbar-twin${props.active === option.id ? ' topbar-twin-active' : ''}`}
      title={props.active === option.id ? `${option.name} is talking to you` : `Talk to ${option.name}`}
      aria-label={props.active === option.id ? `${option.name} (talking to you)` : `Talk to ${option.name}`}
      aria-pressed={props.active === option.id}
      disabled={props.disabled}
      onClick={() => props.onChoose(option.id)}
    >
      <TwinPortrait twin={option.id} size={76} state={stateOf(option.id, props.active, props.speaking)} />
    </button>
  );
  return (
    <div className="topbar-twins">
      {side(TWINS[0]!)}
      {props.orb}
      {side(TWINS[1]!)}
    </div>
  );
}
