/**
 * The background jobs the scheduler runs (spec §4.5, §12, §14 phase 2):
 * - `knowledge-index` (every 15 min, idle): embeds new memory items when `VYOM_EMBEDDINGS=on`.
 * - `file-index` (every 20 min, idle): reads new or changed files from the
 *   folders in `VYOM_KNOWLEDGE_FOLDERS` (bounded per run), embeds some chunks
 *   when embeddings are on too.
 * - `nightly-life` (03:30, idle, on power): per twin, reflection, the diary
 *   entry and today's invented events (fiction, capped at 2);
 * - `reflection-threshold` (every 30 min, idle): reflect early when a twin has
 *   learned 70+ importance since its last reflection (model only);
 * - `weekly-forget` (Sunday 04:00): archive old unimportant episodes, merge
 *   near-duplicate facts;
 * - `weekly-summaries` (Sunday 04:15): rebuild "about the owner" and each
 *   twin's "about my twin" summary (spec §4.5);
 * - `weekly-drift` (Sunday 04:30): identity consistency checks, report to
 *   `<data>/drift/`.
 * The model steps are off by default: without `config.nightlyModel`
 * (VYOM_NIGHTLY_MODEL=on) no model is ever called at night, reflection is a
 * no-op and the diary and fiction use their deterministic paths. Each job opens
 * the memory store for its run only.
 */
import type { AppConfig } from '../config/config.ts';
import {
  MemoryItemStore, modelDiaryWriter, modelReflector, modelSummaryWriter, rebuildSummaries, reflect, shouldReflect, weeklyForget, writeDiary,
  type DiaryWriter, type Reflector, type SummaryWriter, type TwinId,
} from '../empire/memory/index.ts';
import type { JobResult, ScheduledJob } from '../empire/scheduler/index.ts';
import { dailyFiction, runDriftProbes, writeDriftReport } from '../empire/twins/index.ts';
import type { ModelProvider } from '../engines/llm/index.ts';
import { createProvider } from './providers.ts';
import { addMoodEvent } from './twin-state.ts';
import { indexFiles, indexMemories } from './knowledge.ts';

const TWINS: readonly TwinId[] = ['vyom', 'vyomara'];
/** Ten quiet minutes before a nightly job may start. */
const NIGHT_IDLE_SECONDS = 600;

export interface BackgroundJobOptions {
  /** The live configuration (the owner can switch models while the app runs). */
  readonly config: () => AppConfig | undefined;
  /** Where the owner's edited identity cards live, for the drift checks. */
  readonly twinDataFolder?: string;
  /** The model for the optional steps; defaults to the worker. Tests inject a scripted one. */
  readonly provider?: (config: AppConfig) => ModelProvider;
}

interface ModelSteps {
  readonly reflector?: Reflector;
  readonly writer?: DiaryWriter;
  readonly summarizer?: SummaryWriter;
}

function modelSteps(config: AppConfig, options: BackgroundJobOptions): ModelSteps {
  if (!config.nightlyModel) return {};
  const provider = (options.provider ?? createProvider)(config);
  return { reflector: modelReflector(provider), writer: modelDiaryWriter(provider), summarizer: modelSummaryWriter(provider) };
}

function withStore<T>(config: AppConfig, use: (store: MemoryItemStore) => Promise<T>): Promise<T> {
  const store = new MemoryItemStore(config.dataDirectory);
  return use(store).finally(() => store.close());
}

/** A reflection that wrote insights is something learned (spec §5 event table): it moves that twin's mood. */
function noteLearned(config: AppConfig, twin: TwinId, written: number): void {
  if (written > 0) addMoodEvent(config.dataDirectory, twin, 'learned_something');
}

/** One twin's night: reflection (model only), then the diary, then today's fiction. True when anything was written. */
async function nightFor(config: AppConfig, store: MemoryItemStore, twin: TwinId, now: Date, steps: ModelSteps, signal: AbortSignal): Promise<boolean> {
  const reflection = await reflect({ store, twin, now, signal, ...(steps.reflector ? { reflector: steps.reflector } : {}) });
  noteLearned(config, twin, reflection.written.length);
  const diary = await writeDiary({ store, twin, now, signal, ...(steps.writer ? { writer: steps.writer } : {}) });
  const fiction = await dailyFiction({ store, twin, now, signal });
  return reflection.written.length > 0 || diary.entry !== undefined || fiction.length > 0;
}

/** The jobs, ready for `new Scheduler({ jobs })`. */
export function backgroundJobs(options: BackgroundJobOptions): readonly ScheduledJob[] {
  const configured = (): AppConfig => {
    const config = options.config();
    if (!config) throw Object.assign(new Error('No configuration.'), { code: 'no-config' });
    return config;
  };
  return [
    {
      id: 'nightly-life',
      schedule: { kind: 'daily', at: '03:30' },
      idleSeconds: NIGHT_IDLE_SECONDS,
      needsPower: true,
      run: async (signal, { now }): Promise<JobResult> => {
        const config = configured();
        const steps = modelSteps(config, options);
        return withStore<JobResult>(config, async store => {
          let wrote = false;
          for (const twin of TWINS) wrote = (await nightFor(config, store, twin, now, steps, signal)) || wrote;
          return wrote ? 'done' : 'skipped';
        });
      },
    },
    {
      id: 'reflection-threshold',
      schedule: { kind: 'every', minutes: 30 },
      idleSeconds: 120,
      needsPower: true,
      run: async (signal, { now }): Promise<JobResult> => {
        const config = configured();
        if (!config.nightlyModel) return 'skipped';
        const { reflector } = modelSteps(config, options);
        return withStore<JobResult>(config, async store => {
          let wrote = false;
          for (const twin of TWINS) {
            if (!shouldReflect(store, twin, now)) continue;
            const result = await reflect({ store, twin, now, signal, ...(reflector ? { reflector } : {}) });
            noteLearned(config, twin, result.written.length);
            wrote = result.written.length > 0 || wrote;
          }
          return wrote ? 'done' : 'skipped';
        });
      },
    },
    {
      id: 'weekly-forget',
      schedule: { kind: 'weekly', weekday: 0, at: '04:00' },
      idleSeconds: NIGHT_IDLE_SECONDS,
      run: async (_signal, { now }): Promise<JobResult> => withStore<JobResult>(configured(), async store => {
        const result = weeklyForget(store, now);
        return result.archived + result.merged > 0 ? 'done' : 'skipped';
      }),
    },
    {
      id: 'weekly-summaries',
      schedule: { kind: 'weekly', weekday: 0, at: '04:15' },
      idleSeconds: NIGHT_IDLE_SECONDS,
      needsPower: true,
      run: async (signal): Promise<JobResult> => {
        const config = configured();
        const { summarizer } = modelSteps(config, options);
        return withStore<JobResult>(config, async store => {
          const results = await rebuildSummaries({ store, signal, ...(summarizer ? { writer: summarizer } : {}) });
          return results.some(result => result.written) ? 'done' : 'skipped';
        });
      },
    },
    {
      id: 'weekly-drift',
      schedule: { kind: 'weekly', weekday: 0, at: '04:30' },
      idleSeconds: NIGHT_IDLE_SECONDS,
      run: async (signal, { now }): Promise<JobResult> => {
        const config = configured();
        return withStore<JobResult>(config, async store => {
          const report = await runDriftProbes({
            store, now, signal, ...(options.twinDataFolder ? { twinDataFolder: options.twinDataFolder } : {}),
          });
          writeDriftReport(config.dataDirectory, report);
          return 'done';
        });
      },
    },
    {
      // Knowledge index (spec §4.3): embed new memory items, one batch at a time, when the owner is away.
      id: 'knowledge-index',
      schedule: { kind: 'every', minutes: 15 },
      idleSeconds: 60,
      timeoutMs: 5 * 60_000,
      run: async (signal): Promise<JobResult> => {
        const config = configured();
        if (!config.embeddings) return 'skipped';
        return (await indexMemories(config, signal)) > 0 ? 'done' : 'skipped';
      },
    },
    {
      // File knowledge index (spec §4.3): the owner's chosen folders, a bounded slice per run, only when idle.
      id: 'file-index',
      schedule: { kind: 'every', minutes: 20 },
      idleSeconds: 120,
      timeoutMs: 8 * 60_000,
      run: async (signal): Promise<JobResult> => {
        const run = await indexFiles(configured(), signal);
        if (!run) return 'skipped';
        return run.indexed + run.skipped + run.removed + run.embedded > 0 ? 'done' : 'skipped';
      },
    },
  ];
}
