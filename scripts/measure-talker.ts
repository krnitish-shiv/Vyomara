/**
 * `node --experimental-strip-types scripts/measure-talker.ts`: time to first
 * token for small talk on the talker vs the worker, warm (spec §14, padaav 0:
 * small talk first audio < 1.2 s). Needs Ollama with both models pulled.
 */
import { DEFAULT_TALKER_MODEL } from '../src/config/config.ts';
import { OllamaProvider } from '../src/engines/llm/index.ts';
import { talkerSystemPrompt } from '../src/engines/talker.ts';

const baseUrl = process.env.VYOM_OLLAMA_BASE_URL ?? 'http://127.0.0.1:11434';
const models = [process.env.VYOM_TALKER_MODEL ?? DEFAULT_TALKER_MODEL, process.env.VYOM_OLLAMA_MODEL ?? 'qwen3:14b'];
const prompts = ['Hi Vyomara, kaise ho?', 'acha ji, thank you', 'good morning bhai'];

for (const model of models) {
  const provider = new OllamaProvider({ baseUrl, model, numCtx: 4_096, think: false });
  const system = talkerSystemPrompt('vyomara');
  for (const [index, prompt] of ['warm-up', ...prompts].entries()) {
    const started = performance.now();
    let first: number | undefined;
    const result = await provider.complete([{ role: 'user', content: prompt === 'warm-up' ? 'hi' : prompt }], AbortSignal.timeout(120_000), [], () => {
      first ??= performance.now() - started;
    }, system) as { text?: string };
    if (index === 0) continue;
    const total = performance.now() - started;
    console.log(`${model.padEnd(32)} first ${(first ?? total).toFixed(0).padStart(5)} ms  total ${total.toFixed(0).padStart(5)} ms  ${JSON.stringify(result.text?.slice(0, 70))}`);
  }
}
