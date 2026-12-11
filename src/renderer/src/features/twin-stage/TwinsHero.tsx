/**
 * The twins as holograms. `TwinsHero` is the top of the welcome page: Vyom and
 * Vyomara side by side, each with a title; clicking one picks that twin. `TopbarTwins` is the chat header: the same twins, small, beside the
 * orb, the active one lit and the speaking one brighter.
 */
import type { ReactNode } from 'react';
import type { PersonaId } from '../../../../core/persona.ts';
import { HologramBust, type BustState } from './HologramBust.tsx';

const TWINS: readonly { readonly id: PersonaId; readonly name: string; readonly title: string }[] = [
  { id: 'vyom', name: 'Vyom', title: 'The Builder' },
  { id: 'vyomara', name: 'Vyomara', title: 'The Explorer' },
];

function stateOf(twin: PersonaId, active: PersonaId, speaking: boolean): BustState {
  if (twin !== active) return 'dim';
  return speaking ? 'speaking' : 'active';
}

export function TwinsHero(props: {
  readonly active: PersonaId;
  readonly speaking: boolean;
  readonly disabled: boolean;
  readonly onChoose: (twin: PersonaId) => void;
}) {
  return (
    <div className="twins-hero" role="group" aria-label="Your AI twins">
      {TWINS.map(option => (
        <button
          key={option.id}
          type="button"
          className={`twins-hero-twin twins-hero-twin-${option.id}`}
          aria-pressed={props.active === option.id}
          aria-label={`${option.name}, ${option.title}${props.active === option.id ? ' (talking to you)' : ''}`}
          disabled={props.disabled}
          onClick={() => props.onChoose(option.id)}
        >
          <HologramBust twin={option.id} size={150} state={stateOf(option.id, props.active, props.speaking)} />
          <span className="twins-hero-name">{option.name}</span>
          <span className="twins-hero-role">{option.title}</span>
        </button>
      ))}
    </div>
  );
}

export function TopbarTwins(props: { readonly active: PersonaId; readonly speaking: boolean; readonly orb: ReactNode }) {
  const side = (option: (typeof TWINS)[number]) => (
    <span className={`topbar-twin${props.active === option.id ? ' topbar-twin-active' : ''}`} title={`${option.name}, ${option.title}`}>
      <HologramBust twin={option.id} size={62} state={stateOf(option.id, props.active, props.speaking)} />
      <span className="topbar-twin-name">{option.name}</span>
    </span>
  );
  return (
    <div className="topbar-twins">
      {side(TWINS[0]!)}
      {props.orb}
      {side(TWINS[1]!)}
    </div>
  );
}
