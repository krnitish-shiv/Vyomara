import { useEffect, useState } from 'react';
import type { RefObject } from 'react';
import type { DesktopCloudHelper, DesktopEngineStatus, DesktopProactive, DesktopWorkMode } from '../../../../desktop/contracts.ts';
import { breakerText, memoryBar, ollamaHealth } from './saltanat.ts';
import './saltanat.css';

export type SaltanatLink = 'models' | 'permissions' | 'identity' | 'memories' | 'introduction';

/**
 * Saltanat (code-organisation §5.3): one place for how the empire runs. The
 * Engines section is live (Ollama health, work mode, what is loaded against
 * this Mac's memory, each engine's breaker); the rest opens the panels that
 * hold each setting, plus the Mini window switch and a privacy summary.
 */
export function SaltanatPanel({
  headingRef,
  onClose,
  onOpen,
  pipEnabled,
  onPipEnabled,
}: {
  readonly headingRef: RefObject<HTMLHeadingElement | null>;
  readonly onClose: () => void;
  readonly onOpen: (link: SaltanatLink) => void;
  readonly pipEnabled: boolean;
  readonly onPipEnabled: (enabled: boolean) => void;
}) {
  const [engines, setEngines] = useState<DesktopEngineStatus>();
  const [mode, setMode] = useState<DesktopWorkMode>();
  const [cloud, setCloud] = useState<DesktopCloudHelper>();
  const [proactive, setProactive] = useState<DesktopProactive>();
  const [voices, setVoices] = useState<readonly { readonly twin: string; readonly engine: string; readonly speaker: string }[]>();
  const [voiceReady, setVoiceReady] = useState<boolean>();
  const [error, setError] = useState<string>();

  async function refresh(): Promise<void> {
    setError(undefined);
    const [status, work, helper, reach] = await Promise.all([
      window.vyomara.getEngineStatus().catch(() => undefined),
      window.vyomara.getWorkMode().catch(() => undefined),
      window.vyomara.getCloudHelper().catch(() => undefined),
      window.vyomara.getProactive().catch(() => undefined),
    ]);
    setProactive(reach);
    const cards = await Promise.all((['vyom', 'vyomara'] as const).map(twin => window.vyomara.getIdentity(twin).then(view => ({ twin: view.card.name, ...view.card.voice })).catch(() => undefined)));
    setVoices(cards.filter((card): card is NonNullable<typeof card> => card !== undefined));
    setVoiceReady(await window.vyomara.getSpeechSetupStatus().then(status => status.modelReady && status.runtimeAvailable).catch(() => undefined));
    if (!status) setError('Engine status could not be read.');
    setEngines(status);
    setMode(work);
    setCloud(helper);
  }

  useEffect(() => {
    headingRef.current?.focus();
    void refresh();
    const timer = setInterval(() => void refresh(), 10_000);
    return () => clearInterval(timer);
  }, []);

  const health = engines ? ollamaHealth(engines) : undefined;
  const bar = engines ? memoryBar(engines) : undefined;
  const link = (target: SaltanatLink, label: string, detail: string) => (
    <button key={target} type="button" className="saltanat-link" onClick={() => onOpen(target)}>
      <span className="saltanat-link-label">{label}</span>
      <small>{detail}</small>
    </button>
  );

  return (
    <aside id="saltanat-panel" className="activity-panel permissions-panel" aria-label="Settings">
      <div className="panel-heading">
        <div>
          <p className="eyebrow">ENGINES, MODELS AND PRIVACY</p>
          <h2 ref={headingRef} tabIndex={-1}>Settings</h2>
        </div>
        <button className="history-close" type="button" onClick={onClose}>Close</button>
      </div>
      <div className="history-content">
        <section className="saltanat-section" aria-labelledby="saltanat-engines">
          <p id="saltanat-engines" className="history-review-title">Engines</p>
          {!engines && !error && <p className="history-message" role="status">Loading…</p>}
          {error && <p className="history-message history-error" role="alert">{error}</p>}
          {engines && health && (
            <>
              <p className={`saltanat-health saltanat-health-${health.tone}`} role="status">
                <span className="saltanat-dot" aria-hidden="true" />
                {health.text}
              </p>
              {mode && (
                <p className="saltanat-mode">
                  Mode: <strong>{mode.label}</strong> · {mode.model} · {Math.round(mode.contextTokens / 1024)}k context
                  <button type="button" className="history-delete" onClick={() => onOpen('models')}>Change</button>
                </p>
              )}
              {bar && (
                <div className="saltanat-memory">
                  <div className="saltanat-bar" role="meter" aria-label="Memory used by models" aria-valuemin={0} aria-valuemax={engines.totalGb} aria-valuenow={engines.usedGb}>
                    <span className={`saltanat-bar-fill saltanat-bar-${bar.tone}`} style={{ width: `${bar.percent}%` }} />
                  </div>
                  <small>{bar.text}</small>
                </div>
              )}
              {engines.loaded.length > 0 && (
                <ul className="saltanat-loaded">
                  {engines.loaded.map(model => (
                    <li key={model.name}>
                      <span>{model.name}</span>
                      <small>{model.gb} GB{model.contextTokens ? ` · ${Math.round(model.contextTokens / 1024)}k` : ''}</small>
                    </li>
                  ))}
                </ul>
              )}
              <ul className="saltanat-breakers" aria-label="Breakers">
                {engines.breakers.length === 0
                  ? <li><small>No engine has been called yet in this session.</small></li>
                  : engines.breakers.map(breaker => {
                    const text = breakerText(breaker.state);
                    return (
                      <li key={breaker.label}>
                        <span>{breaker.label}</span>
                        <small className={`saltanat-breaker saltanat-breaker-${breaker.state}`}>{text}</small>
                      </li>
                    );
                  })}
              </ul>
            </>
          )}
        </section>

        <section className="saltanat-section" aria-labelledby="saltanat-settings">
          <p id="saltanat-settings" className="history-review-title">More settings</p>
          <div className="saltanat-links">
            {link('models', 'Models', 'Worker, talker, context, voice model, work mode')}
            {link('permissions', 'Permissions', cloud ? `Full control, cloud helper ${cloud.enabled ? 'on' : 'off'}` : 'Full control, cloud helper')}
            {link('identity', 'Twins', 'Identity cards and the evolving self')}
            {link('memories', 'Memory', 'Memories, diaries and skills; edit or forget')}
            {link('introduction', 'Introduction', 'Replay the first-run introduction and mic test')}
          </div>
          <label className="saltanat-switch">
            <input type="checkbox" checked={pipEnabled} onChange={event => onPipEnabled(event.target.checked)} />
            <span>Mini window over other apps</span>
          </label>
        </section>

        {voices && voices.length > 0 && (
          <section className="saltanat-section" aria-labelledby="saltanat-voices">
            <p id="saltanat-voices" className="history-review-title">Voices</p>
            <ul className="saltanat-loaded">
              {voices.map(voice => (
                <li key={voice.twin}>
                  <span>{voice.twin}</span>
                  <small>{voice.speaker} · {voice.engine}</small>
                </li>
              ))}
            </ul>
            <small className="saltanat-note">
              {voiceReady === undefined ? '' : voiceReady ? 'Offline listening is ready.' : 'Offline listening is not set up yet: press the orb to download the voice model.'} Voices are part of each twin's card (Pehchaan).
            </small>
          </section>
        )}

        {proactive && (
          <section className="saltanat-section" aria-labelledby="saltanat-proactive">
            <p id="saltanat-proactive" className="history-review-title">Proactive messages</p>
            <label className="saltanat-switch">
              <input
                type="checkbox"
                checked={proactive.enabled}
                onChange={event => void window.vyomara.setProactive({ enabled: event.target.checked }).then(setProactive).catch(() => undefined)}
              />
              <span>Twins may speak first (at most {proactive.cap} a day, never 22:00–08:00 or during a task)</span>
            </label>
            <label className="saltanat-switch">
              <input
                type="checkbox"
                checked={proactive.calendar}
                disabled={!proactive.enabled}
                onChange={event => void window.vyomara.setProactive({ calendar: event.target.checked }).then(setProactive).catch(() => undefined)}
              />
              <span>Calendar heads-up 5–30 minutes before an event (reads your Calendar)</span>
            </label>
            <label className="saltanat-switch">
              <span>At most</span>
              <select
                value={proactive.cap}
                disabled={!proactive.enabled}
                aria-label="Proactive messages a day"
                onChange={event => void window.vyomara.setProactive({ cap: Number(event.target.value) }).then(setProactive).catch(() => undefined)}
              >
                {[1, 2, 3, 4, 5].map(cap => <option key={cap} value={cap}>{cap}</option>)}
              </select>
              <span>a day</span>
            </label>
            <small className="saltanat-note">Today: {proactive.sentToday} of {proactive.cap}</small>
          </section>
        )}

        <section className="saltanat-section" aria-labelledby="saltanat-privacy">
          <p id="saltanat-privacy" className="history-review-title">Privacy</p>
          <ul className="saltanat-privacy">
            <li>Conversations, voice and memories stay on this Mac.</li>
            <li>Incognito (in the message box): that conversation writes no memory.</li>
            <li>{cloud?.enabled ? 'Cloud helper is ON: hard tasks without private data may go to the free cloud model.' : 'Cloud helper is off: nothing leaves this Mac.'}</li>
            <li>Passwords and keys are never saved.</li>
          </ul>
        </section>
      </div>
    </aside>
  );
}
