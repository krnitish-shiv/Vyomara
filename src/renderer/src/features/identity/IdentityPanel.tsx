/**
 * Pehchaan-patra editor (code-organisation §5.3): the owner edits each twin's
 * identity card (spec §3.1) and sees the text the twin reads every turn.
 * Name, voice and the honesty rails stay fixed; the main process enforces it.
 * Below the card: the evolving self and its changelog (SelfSection).
 */
import { MoodLine } from '../mood/MoodLine.tsx';
import { useEffect, useRef, useState } from 'react';
import type { RefObject } from 'react';
import type { PersonaId } from '../../../../core/persona.ts';
import type { DesktopIdentityCard, DesktopIdentityView } from '../../../../desktop/contracts.ts';
import { SelfSection } from './SelfSection.tsx';
import './identity.css';

const MAX_EXAMPLES = 10;
const SENTENCE_LENGTHS = ['short', 'medium', 'long'] as const;
const TWINS: readonly { readonly id: PersonaId; readonly name: string }[] = [
  { id: 'vyom', name: 'Vyom' },
  { id: 'vyomara', name: 'Vyomara' },
];

/** The editable fields as the form holds them: lists are one line per item. */
interface Draft {
  readonly ageFeel: string;
  readonly backstory: string;
  readonly values: string;
  readonly strengths: string;
  readonly tastes: string;
  readonly markers: string;
  readonly sentenceLength: string;
  readonly examples: readonly { readonly user: string; readonly twin: string }[];
}

const toLines = (items: readonly string[]): string => items.join('\n');
const fromLines = (text: string): string[] => text.split('\n').map(line => line.trim()).filter(line => line !== '');

function draftOf(card: DesktopIdentityCard): Draft {
  return {
    ageFeel: card.ageFeel,
    backstory: toLines(card.backstoryAnchors),
    values: toLines(card.coreValues),
    strengths: toLines(card.strengths),
    tastes: toLines(Object.entries(card.tastes).map(([kind, items]) => `${kind}: ${items.join(', ')}`)),
    markers: toLines(card.speechStyle.markers),
    sentenceLength: card.speechStyle.sentenceLength,
    examples: card.fewShot,
  };
}

/** The draft as a card, or the reason it cannot be one (tastes need "kind: a, b"). */
function cardOf(base: DesktopIdentityCard, draft: Draft): { readonly card?: DesktopIdentityCard; readonly problem?: string } {
  const tastes: Record<string, string[]> = {};
  for (const line of fromLines(draft.tastes)) {
    const colon = line.indexOf(':');
    if (colon <= 0) return { problem: `Write each taste as “kind: item, item” (${line.slice(0, 40)}).` };
    tastes[line.slice(0, colon).trim()] = line.slice(colon + 1).split(',').map(item => item.trim()).filter(item => item !== '');
  }
  return {
    card: {
      ...base,
      ageFeel: draft.ageFeel.trim(),
      backstoryAnchors: fromLines(draft.backstory),
      coreValues: fromLines(draft.values),
      strengths: fromLines(draft.strengths),
      tastes,
      speechStyle: { ...base.speechStyle, markers: fromLines(draft.markers), sentenceLength: draft.sentenceLength.trim() },
      fewShot: draft.examples.map(pair => ({ user: pair.user.trim(), twin: pair.twin.trim() })),
    },
  };
}

/** Electron prefixes errors from the main process; the owner needs only the reason. */
function reason(cause: unknown, fallback: string): string {
  const text = cause instanceof Error ? cause.message : '';
  return text.replace(/^Error invoking remote method '[^']+': (?:Error: )?/u, '') || fallback;
}

export function IdentityPanel({
  headingRef,
  onClose,
  initialTwin,
}: {
  readonly headingRef: RefObject<HTMLHeadingElement | null>;
  readonly onClose: () => void;
  readonly initialTwin: PersonaId;
}) {
  const [twin, setTwin] = useState<PersonaId>(initialTwin);
  const [view, setView] = useState<DesktopIdentityView>();
  const [draft, setDraft] = useState<Draft>();
  const [preview, setPreview] = useState<string>();
  const [problem, setProblem] = useState<string>();
  const [error, setError] = useState<string>();
  const [notice, setNotice] = useState<string>();
  const [saving, setSaving] = useState(false);
  /** A twin the owner switched to while this card had unsaved edits (waits for Discard). */
  const [pendingTwin, setPendingTwin] = useState<PersonaId>();
  const previewRequest = useRef(0);

  useEffect(() => {
    headingRef.current?.focus();
  }, []);

  useEffect(() => {
    let current = true;
    setView(undefined);
    setDraft(undefined);
    setError(undefined);
    setNotice(undefined);
    window.vyomara.getIdentity(twin).then(loaded => {
      if (!current) return;
      setView(loaded);
      setDraft(draftOf(loaded.card));
      setPreview(loaded.preview);
      setProblem(undefined);
    }).catch(cause => { if (current) setError(reason(cause, 'The identity card could not be loaded.')); });
    return () => { current = false; };
  }, [twin]);

  // Live preview: the main process renders the draft exactly as a turn would.
  useEffect(() => {
    if (!view || !draft) return;
    const built = cardOf(view.card, draft);
    const request = ++previewRequest.current;
    if (!built.card) {
      setProblem(built.problem);
      return;
    }
    const card = built.card;
    const timer = setTimeout(() => {
      window.vyomara.previewIdentity(twin, card).then(result => {
        if (request !== previewRequest.current) return;
        setProblem(result.problem);
        if (result.preview !== undefined) setPreview(result.preview);
      }).catch(() => undefined);
    }, 250);
    return () => clearTimeout(timer);
  }, [draft]);

  const dirty = view !== undefined && draft !== undefined && JSON.stringify(draft) !== JSON.stringify(draftOf(view.card));

  function chooseTwin(next: PersonaId): void {
    if (next === twin) return;
    if (dirty) setPendingTwin(next);
    else setTwin(next);
  }

  const update = (change: Partial<Draft>): void => {
    setNotice(undefined);
    setDraft(current => (current ? { ...current, ...change } : current));
  };

  async function save(): Promise<void> {
    if (!view || !draft) return;
    const built = cardOf(view.card, draft);
    if (!built.card) {
      setProblem(built.problem);
      return;
    }
    setSaving(true);
    setError(undefined);
    try {
      const saved = await window.vyomara.saveIdentity(twin, built.card);
      setView(saved);
      setDraft(draftOf(saved.card));
      setPreview(saved.preview);
      setNotice(`Saved. ${saved.card.name} uses this card from the next message.`);
    } catch (cause) {
      setError(reason(cause, 'The identity card could not be saved.'));
    } finally {
      setSaving(false);
    }
  }

  async function reset(): Promise<void> {
    setSaving(true);
    setError(undefined);
    try {
      const restored = await window.vyomara.resetIdentity(twin);
      setView(restored);
      setDraft(draftOf(restored.card));
      setPreview(restored.preview);
      setNotice(`${restored.card.name}’s default card is back.`);
    } catch (cause) {
      setError(reason(cause, 'The identity card could not be reset.'));
    } finally {
      setSaving(false);
    }
  }

  const name = TWINS.find(option => option.id === twin)?.name ?? 'Vyom';
  const lines = (label: string, field: 'backstory' | 'values' | 'strengths' | 'tastes' | 'markers', hint: string) => (
    <label className="identity-field">
      <span>{label}</span>
      <textarea
        rows={Math.min(8, Math.max(3, (draft?.[field].split('\n').length ?? 3) + 1))}
        value={draft?.[field] ?? ''}
        onChange={event => update({ [field]: event.target.value })}
        disabled={saving}
        spellCheck={false}
        aria-describedby={`identity-hint-${field}`}
      />
      <small id={`identity-hint-${field}`}>{hint}</small>
    </label>
  );
  const sentenceOptions = draft && !SENTENCE_LENGTHS.some(option => option === draft.sentenceLength)
    ? [...SENTENCE_LENGTHS, draft.sentenceLength]
    : SENTENCE_LENGTHS;

  return (
    <aside id="identity-panel" className="activity-panel permissions-panel identity-panel" aria-label="Identity cards">
      <div className="panel-heading">
        <div>
          <p className="eyebrow">WHO THE TWINS ARE</p>
          <h2 ref={headingRef} tabIndex={-1}>Identity cards</h2>
        </div>
        <button className="history-close" type="button" onClick={onClose}>Close</button>
      </div>
      <div className="history-content">
        <div className="model-segmented identity-twins" role="radiogroup" aria-label="Twin">
          {TWINS.map(option => (
            <button
              key={option.id}
              type="button"
              role="radio"
              aria-checked={twin === option.id}
              className={twin === option.id ? 'model-segment-active' : ''}
              onClick={() => chooseTwin(option.id)}
              disabled={saving}
            >
              {option.name}
            </button>
          ))}
        </div>
        <div className="identity-mood">
          <span className="identity-mood-label">Mood</span>
          <MoodLine twin={twin} refreshKey={twin} />
        </div>
        {pendingTwin && (
          <div className="history-card-confirm identity-unsaved" role="alert">
            <span>Unsaved changes to {TWINS.find(option => option.id === twin)?.name}’s card. Discard them?</span>
            <div>
              <button className="history-danger" type="button" onClick={() => { setTwin(pendingTwin); setPendingTwin(undefined); }}>Discard</button>
              <button className="file-operation-reject" type="button" onClick={() => setPendingTwin(undefined)}>Keep editing</button>
            </div>
          </div>
        )}
        {!draft && !error && <p className="history-message" role="status">Loading…</p>}
        {draft && view && (
          <form className="identity-form" onSubmit={event => { event.preventDefault(); void save(); }} aria-label={`${name}’s identity card`}>
            <p className="history-message">
              {view.edited ? 'Your edited card is in use.' : 'The default card is in use.'} Write in Roman Hindi or English.
            </p>
            <label className="identity-field">
              <span>Age feel</span>
              <input type="text" value={draft.ageFeel} maxLength={40} onChange={event => update({ ageFeel: event.target.value })} disabled={saving} />
            </label>
            {lines('Backstory anchors', 'backstory', 'One fact per line; the twin never contradicts these.')}
            {lines('Values', 'values', 'One per line.')}
            {lines('Strengths', 'strengths', 'One per line.')}
            {lines('Tastes', 'tastes', 'One kind per line: “music: lo-fi, old Bollywood”.')}
            {lines('Speech markers', 'markers', 'Words and habits, one per line.')}
            <fieldset className="identity-field identity-sentence">
              <legend>Sentence length</legend>
              <div className="model-segmented" role="radiogroup" aria-label="Sentence length">
                {sentenceOptions.map(option => (
                  <button
                    key={option}
                    type="button"
                    role="radio"
                    aria-checked={draft.sentenceLength === option}
                    className={draft.sentenceLength === option ? 'model-segment-active' : ''}
                    onClick={() => update({ sentenceLength: option })}
                    disabled={saving}
                  >
                    {option}
                  </button>
                ))}
              </div>
            </fieldset>
            <fieldset className="identity-field">
              <legend>Example exchanges (style only, not actions)</legend>
              <ol className="identity-examples">
                {draft.examples.map((pair, index) => (
                  <li key={index} className="identity-example">
                    <input
                      type="text"
                      value={pair.user}
                      maxLength={200}
                      placeholder="You say…"
                      aria-label={`Example ${index + 1}: what you say`}
                      onChange={event => update({ examples: draft.examples.map((item, at) => (at === index ? { ...item, user: event.target.value } : item)) })}
                      disabled={saving}
                    />
                    <input
                      type="text"
                      value={pair.twin}
                      maxLength={200}
                      placeholder={`${name} says…`}
                      aria-label={`Example ${index + 1}: what ${name} says`}
                      onChange={event => update({ examples: draft.examples.map((item, at) => (at === index ? { ...item, twin: event.target.value } : item)) })}
                      disabled={saving}
                    />
                    <button
                      className="history-delete"
                      type="button"
                      onClick={() => update({ examples: draft.examples.filter((_, at) => at !== index) })}
                      disabled={saving}
                      aria-label={`Remove example ${index + 1}`}
                    >
                      Remove
                    </button>
                  </li>
                ))}
              </ol>
              <button
                className="history-action"
                type="button"
                onClick={() => update({ examples: [...draft.examples, { user: '', twin: '' }] })}
                disabled={saving || draft.examples.length >= MAX_EXAMPLES}
              >
                Add example
              </button>
            </fieldset>
            {problem && <p className="history-message history-error" role="alert">{problem}</p>}
            <div className="identity-actions">
              <button className="model-use" type="submit" disabled={saving || problem !== undefined}>Save</button>
              <button className="history-action" type="button" onClick={() => void reset()} disabled={saving || !view.edited}>
                Reset to default
              </button>
            </div>
            {notice && <p className="history-notice" role="status">{notice}</p>}
            <p className="history-review-title">Preview: what {name} reads every turn</p>
            <pre className="history-reviewed-message identity-preview" aria-label={`Preview of ${name}’s card`}>{preview}</pre>
          </form>
        )}
        {error && <p className="history-message history-error" role="alert">{error}</p>}
        {!pendingTwin && <SelfSection key={twin} twin={twin} name={name} />}
        <p className="planned-note">Cards stay on this Mac. Name, voice and the honesty rules stay fixed; the twins can never change their own card.</p>
      </div>
    </aside>
  );
}
