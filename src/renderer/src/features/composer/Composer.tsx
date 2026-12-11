/** The message box: text, dictation, send, pictures (attach, paste, drop), "Plan first" and "Incognito". */
import type { Dispatch, FormEvent, RefObject, SetStateAction } from 'react';
import { MAX_ATTACHMENTS, type Attachment } from './attachments.ts';

/** The farmaan line's cap (main's MAX_WAITING, ADR-0040); main refuses a sixth anyway. */
const MAX_WAITING_FARMAANS = 5;

export function Composer(props: {
  /** A visual mood class for the box (e.g. while a reply is being written). */
  readonly mood: string | undefined;
  /** Speech is being heard and the box is empty. */
  readonly hearing: boolean;
  readonly onSubmit: (event: FormEvent<HTMLFormElement>) => void;
  readonly onAddFiles: (files: readonly File[]) => void;
  readonly assistantName: string;
  readonly promptRef: RefObject<HTMLTextAreaElement | null>;
  readonly prompt: string;
  readonly setPrompt: (value: string) => void;
  readonly placeholder: string;
  readonly requestPending: boolean;
  /**
   * Farmaans waiting in line (ADR-0040). While a request runs the box stays
   * open: what is sent then joins the line (at most five wait).
   */
  readonly waiting?: number;
  readonly isDictating: () => boolean;
  readonly onStopDictation: () => void;
  readonly dictation: 'main' | 'pip' | undefined;
  readonly onToggleDictation: () => void;
  readonly speechRuntimeAvailable: boolean | undefined;
  readonly voiceDownloading: boolean;
  readonly voiceDownloadProgress: number | undefined;
  readonly voiceError: string | undefined;
  readonly attachments: readonly Attachment[];
  readonly setAttachments: Dispatch<SetStateAction<Attachment[]>>;
  readonly imageInputRef: RefObject<HTMLInputElement | null>;
  readonly planMode: boolean;
  readonly setPlanMode: Dispatch<SetStateAction<boolean>>;
  /** This conversation writes no memory. */
  readonly incognito: boolean;
  readonly setIncognito: Dispatch<SetStateAction<boolean>>;
}) {
  const { prompt, requestPending, dictation, attachments, planMode, incognito } = props;
  const waiting = props.waiting ?? 0;
  /** Text can still be sent while a request runs: it joins the line. Full line: wait. */
  const lineFull = requestPending && waiting >= MAX_WAITING_FARMAANS;
  return (
      <form
        className={`composer${props.mood ? ` composer-${props.mood}` : ''}${props.hearing ? ' composer-hearing' : ''}`}
        onSubmit={props.onSubmit}
        onDragOver={event => { if ([...event.dataTransfer.items].some(item => item.type.startsWith('image/'))) event.preventDefault(); }}
        onDrop={event => {
          const files = [...event.dataTransfer.files].filter(file => file.type.startsWith('image/'));
          if (files.length === 0) return;
          event.preventDefault();
          props.onAddFiles(files);
        }}
      >
        <label className="visually-hidden" htmlFor="prompt">Message {props.assistantName}</label>
        <textarea
          ref={props.promptRef}
          id="prompt"
          value={prompt}
          onChange={event => {
            props.setPrompt(event.target.value);
          }}
          placeholder={lineFull ? 'Line bhari hai, ek kaam khatam hone dijiye…' : props.placeholder}
          rows={1}
          maxLength={32000}
          disabled={lineFull}
          onPaste={event => {
            const files = [...event.clipboardData.files].filter(file => file.type.startsWith('image/'));
            if (files.length === 0) return;
            event.preventDefault();
            props.onAddFiles(files);
          }}
          onKeyDown={event => {
            if (event.key === 'Enter' && !event.shiftKey) {
              event.preventDefault();
              if (props.isDictating()) {
                props.onStopDictation();
                return;
              }
              event.currentTarget.form?.requestSubmit();
            }
          }}
        />
        <div className="composer-rail">
            <button
              className={`voice-input-button${dictation === 'main' ? ' voice-input-dictating' : ''}`}
              type="button"
              onClick={props.onToggleDictation}
              disabled={!props.speechRuntimeAvailable || props.voiceDownloading || requestPending || dictation === 'pip'}
              aria-label={dictation === 'main' ? 'Stop recording' : 'Record a message'}
              aria-pressed={dictation === 'main'}
              title={props.speechRuntimeAvailable === false
                ? 'Install whisper.cpp to enable offline voice input'
                : dictation === 'main'
                  ? 'Stop recording; the text stays in the box to edit before sending'
                  : 'Record: tap to start, tap again to stop'}
            >
              {dictation === 'main' ? (
                <svg viewBox="0 0 24 24" aria-hidden="true">
                  <rect x="6.5" y="6.5" width="11" height="11" rx="2.5" />
                </svg>
              ) : (
                <svg viewBox="0 0 24 24" aria-hidden="true">
                  <rect x="9" y="2.5" width="6" height="12" rx="3" />
                  <path d="M5.5 11.5a6.5 6.5 0 0 0 13 0M12 18v3.5M9 21.5h6" />
                </svg>
              )}
            </button>
            <button
              className="send-button"
              type="submit"
              disabled={lineFull || (!prompt.trim() && attachments.length === 0) || (requestPending && attachments.length > 0)}
              aria-label={requestPending ? 'Add to the line' : 'Send message'}
            >
              <svg viewBox="0 0 24 24" aria-hidden="true">
                <path d="M12 19V5m-7 7 7-7 7 7" />
              </svg>
            </button>
        </div>
        <div className="composer-tools">
          <input
            ref={props.imageInputRef}
            type="file"
            accept="image/png,image/jpeg,image/webp,image/gif"
            multiple
            hidden
            onChange={event => {
              props.onAddFiles([...(event.target.files ?? [])]);
              event.target.value = '';
            }}
          />
          <button
            type="button"
            className="composer-tool"
            onClick={() => props.imageInputRef.current?.click()}
            disabled={requestPending || attachments.length >= MAX_ATTACHMENTS}
            title="Attach a screenshot or photo (or paste / drop it here). Needs a model marked Vision."
          >
            <svg viewBox="0 0 24 24" aria-hidden="true"><rect x="3.5" y="5" width="17" height="14" rx="2.5" /><circle cx="9" cy="10" r="1.8" /><path d="m4.5 17.5 5-5 3.5 3.5 2.5-2.5 4 4" /></svg>
            Picture
          </button>
          <button
            type="button"
            className={`composer-tool${planMode ? ' composer-tool-active' : ''}`}
            aria-pressed={planMode}
            onClick={() => props.setPlanMode(current => !current)}
            disabled={requestPending}
            title={`${props.assistantName} looks around and replies with a plan first; nothing is changed until you say go ahead.`}
          >
            <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M8 6h11M8 12h11M8 18h11" /><path d="m3.5 6 1 1 2-2M3.5 12l1 1 2-2M3.5 18l1 1 2-2" /></svg>
            Plan first
          </button>
          <button
            type="button"
            className={`composer-tool composer-incognito${incognito ? ' composer-tool-active' : ''}`}
            aria-pressed={incognito}
            onClick={() => props.setIncognito(current => !current)}
            disabled={requestPending}
            title="Incognito: this conversation writes no memory. What is already remembered is still used."
          >
            <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 11h18M6 11l1.5-5h9L18 11" /><circle cx="7.5" cy="16" r="2.5" /><circle cx="16.5" cy="16" r="2.5" /><path d="M10 16h4" /></svg>
            Incognito
          </button>
          {attachments.length > 0 && (
            <ul className="composer-attachments" aria-label="Attached pictures">
              {attachments.map(attachment => (
                <li key={attachment.id}>
                  <img src={attachment.dataUrl} alt={attachment.name} />
                  <button type="button" aria-label={`Remove ${attachment.name}`} onClick={() => props.setAttachments(current => current.filter(item => item.id !== attachment.id))}>×</button>
                </li>
              ))}
            </ul>
          )}
        </div>
        {waiting > 0 && (
          <p className="composer-voice-status composer-line-note" role="status">{waiting} farmaan line mein · Bahi-khata mein dekhiye ya hataiye</p>
        )}
        {incognito && (
          <p className="composer-voice-status composer-incognito-note" role="status">Incognito: this conversation writes no memory.</p>
        )}
        {(props.voiceError || props.voiceDownloading) && (
          <p className={`composer-voice-status${props.voiceError ? ' composer-voice-error' : ''}`} role={props.voiceError ? 'alert' : 'status'}>
            {props.voiceError ?? `Downloading offline voice model… ${props.voiceDownloadProgress ?? 0}%`}
          </p>
        )}
      </form>
  );
}
