/** The top bar: brand mark and wordmark, the orbital rails and compact orb once a conversation starts, and the engine status button. */
import { useEffect, useRef, useState } from 'react';
import type { ComponentProps, RefObject } from 'react';
import type { PersonaId } from '../../../../core/persona.ts';
import { BrandMark, VoiceOrb } from '../../ui/brand.tsx';
import { TopbarTwins } from '../twin-stage/TwinsHero.tsx';
import vyomaraWordmark from '../../ui/assets/vyomara-wordmark.png';

export function Topbar(props: {
  /** Number of messages: the rails and the compact orb show once there is one. */
  readonly messageCount: number;
  /** The conversation column the rails dip under. */
  readonly conversationRef: RefObject<HTMLElement | null>;
  readonly brandActive: boolean;
  readonly orb: Omit<ComponentProps<typeof VoiceOrb>, 'compact' | 'mini'>;
  readonly statusRef: RefObject<HTMLButtonElement | null>;
  readonly statusTitle: string;
  readonly status: string;
  readonly statusError: boolean;
  readonly modelsOpen: boolean;
  readonly onToggleModels: () => void;
  readonly persona: PersonaId;
  readonly speaking: boolean;
  readonly choosing: boolean;
  readonly onChooseTwin: (twin: PersonaId) => void;
}) {
  const { messageCount, conversationRef: conversation } = props;
  const [orbRailGeometry, setOrbRailGeometry] = useState<{ readonly width: number; readonly center: number; readonly span: number }>();
  const topbar = useRef<HTMLElement>(null);
  const orbitalHeaderRails = useRef<SVGSVGElement>(null);

  useEffect(() => {
    if (messageCount === 0) {
      setOrbRailGeometry(undefined);
      return;
    }

    const header = topbar.current;
    const conversationSection = conversation.current;
    const rails = orbitalHeaderRails.current;
    if (!header || !conversationSection || !rails) return;

    let frame = 0;
    const updateGeometry = (): void => {
      window.cancelAnimationFrame(frame);
      frame = window.requestAnimationFrame(() => {
        const bounds = rails.getBoundingClientRect();
        const conversationBounds = conversationSection.getBoundingClientRect();
        const width = bounds.width;
        const center = conversationBounds.left + conversationBounds.width / 2 - bounds.left;
        const span = Math.min(108, center - 8, width - center - 8);
        if (width <= 0 || span <= 0) return;

        const next = {
          width: Math.round(width * 100) / 100,
          center: Math.round(center * 100) / 100,
          span: Math.round(span * 100) / 100,
        };
        setOrbRailGeometry(current =>
          current?.width === next.width && current.center === next.center && current.span === next.span
            ? current
            : next,
        );
      });
    };

    const observer = new ResizeObserver(updateGeometry);
    observer.observe(header);
    observer.observe(conversationSection);
    window.addEventListener('resize', updateGeometry);
    updateGeometry();
    return () => {
      window.cancelAnimationFrame(frame);
      observer.disconnect();
      window.removeEventListener('resize', updateGeometry);
    };
  }, [messageCount]);

  return (
      <header className="topbar" ref={topbar}>
        <a className="brand topbar-brand" href="#" aria-label="Vyomara home">
          <span className="brand-mark"><BrandMark active={props.brandActive} /></span>
          <span className="topbar-brand-copy">
            <img className="topbar-wordmark" src={vyomaraWordmark} alt="Vyomara" />
            <small>AI Twins. One Orbit. Your Control.</small>
          </span>
        </a>
        {messageCount > 0 && (
          <svg
            ref={orbitalHeaderRails}
            className={`orbital-header-rails${orbRailGeometry ? '' : ' orbital-header-rails-pending'}`}
            viewBox={`0 0 ${orbRailGeometry?.width ?? 1000} 40`}
            aria-hidden="true"
          >
            <defs>
              <linearGradient id="orbital-header-gradient">
                <stop offset="0%" stopColor="#278bff" stopOpacity=".78" />
                <stop offset="50%" stopColor="#6476ff" stopOpacity=".52" />
                <stop offset="100%" stopColor="#b84aff" stopOpacity=".78" />
              </linearGradient>
            </defs>
            {orbRailGeometry && (
              <path
                className="orbital-header-rail"
                d={`M0 5 H${orbRailGeometry.center - orbRailGeometry.span} C${orbRailGeometry.center - orbRailGeometry.span / 2} 5 ${orbRailGeometry.center - orbRailGeometry.span / 2} 32 ${orbRailGeometry.center} 32 C${orbRailGeometry.center + orbRailGeometry.span / 2} 32 ${orbRailGeometry.center + orbRailGeometry.span / 2} 5 ${orbRailGeometry.center + orbRailGeometry.span} 5 H${orbRailGeometry.width}`}
              />
            )}
          </svg>
        )}
        {messageCount > 0 && (
          <div className="topbar-orbit">
            <TopbarTwins active={props.persona} speaking={props.speaking} disabled={props.choosing} onChoose={props.onChooseTwin} orb={<VoiceOrb {...props.orb} compact />} />
          </div>
        )}
        <button
          ref={props.statusRef}
          className="provider-status provider-status-button"
          type="button"
          title={props.statusTitle}
          onClick={props.onToggleModels}
          aria-expanded={props.modelsOpen}
        >
          <span className={`status-dot ${props.statusError ? 'status-dot-error' : ''}`} />
          <span>{props.status}</span>
          <span aria-hidden="true">▾</span>
        </button>
      </header>
  );
}
