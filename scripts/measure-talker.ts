/**
 * `node --experimental-strip-types scripts/measure-talker.ts`: time to first
 * token for small talk on the talker vs the worker, warm (spec §14, padaav 0:
 * small talk first audio < 1.2 s). Needs Ollama with both models pulled.
 */
import { DEFAULT_TALKER_MODEL } from '../src/config/config.ts';
import { OllamaProvider } from '../src/engines/llm/index.ts';
import { describeResidency, loadedModels } from '../src/engines/residency.ts';
import { talkerSystemPrompt } from '../src/engines/talker.ts';

const baseUrl = process.env.VYOM_OLLAMA_BASE_URL ?? 'http://127.0.0.1:11434';
const talker = process.env.VYOM_TALKER_MODEL ?? DEFAULT_TALKER_MODEL;
const worker = process.env.VYOM_OLLAMA_MODEL ?? 'qwen3:14b';
const workerCtx = Number(process.env.VYOM_OLLAMA_NUM_CTX ?? 32_768);
// worker first (as in a real session), then the talker, then the worker again: does the talker evict it?
const models: readonly [string, number][] = [[worker, workerCtx], [talker, 4_096], [worker, workerCtx]];
const prompts = ['Hi Vyomara, kaise ho?', 'acha ji, thank you', 'good morning bhai'];

for (const [model, numCtx] of models) {
  const provider = new OllamaProvider({ baseUrl, model, numCtx, think: false });
  const system = talkerSystemPrompt('vyomara');
  for (const [index, prompt] of ['hi', ...prompts].entries()) {
    const started = performance.now();
    let first: number | undefined;
    const result = await provider.complete([{ role: 'user', content: prompt }], AbortSignal.timeout(180_000), [], () => {
      first ??= performance.now() - started;
    }, system) as { text?: string };
    const total = performance.now() - started;
    const label = index === 0 ? 'load+first' : 'warm';
    console.log(`${model.padEnd(32)} ${label.padEnd(10)} first ${(first ?? total).toFixed(0).padStart(6)} ms  total ${total.toFixed(0).padStart(6)} ms  ${JSON.stringify(result.text?.slice(0, 60))}`);
  }
  console.log(`  loaded now: ${describeResidency(await loadedModels(baseUrl))}`);
}
