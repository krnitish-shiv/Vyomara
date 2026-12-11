/**
 * `VYOM_CLOUD_HELPER=coarena COARENA_API_KEY=… node --experimental-strip-types scripts/try-cloud-helper.ts`
 *
 * A manual check of the opt-in cloud helper (ADR-0035): reads today's budget
 * (GET /limits) and sends one harmless prompt to each configured model in
 * fallback order until one answers. Prints the model, seconds and reply.
 * Never prints the key. Remember: Coarena keeps every prompt, so send nothing
 * private from here either.
 */
import { loadConfig } from '../src/config/config.ts';
import { OpenAICompatibleProvider, ProviderError } from '../src/engines/llm/index.ts';

const config = loadConfig({ ...process.env, VYOM_DATA_DIR: process.env.VYOM_DATA_DIR ?? '/tmp/vyomara-try-cloud-unused' });
const cloud = config.cloudHelper;
if (!cloud) {
  console.error('The cloud helper is off. Set VYOM_CLOUD_HELPER=coarena and COARENA_API_KEY to try it.');
  process.exit(1);
}

const provider = (model: string) => new OpenAICompatibleProvider({ id: cloud.service, baseUrl: cloud.baseUrl, model, apiKey: cloud.apiKey, timeoutMs: 60_000 });
const describe = (error: unknown): string => (error instanceof ProviderError ? `${error.code}: ${error.message}` : 'unexpected error');

try {
  console.log('limits:', await provider(cloud.models[0]!).limits());
} catch (error) {
  console.log('limits: not available,', describe(error));
}

const prompt = 'In one sentence: why is the sky blue?';
for (const model of cloud.models) {
  const started = performance.now();
  try {
    const reply = await provider(model).complete([{ role: 'user', content: prompt }], AbortSignal.timeout(90_000), [], undefined, 'Answer briefly.');
    const seconds = ((performance.now() - started) / 1000).toFixed(1);
    const text = reply.kind === 'final' ? reply.text : reply.content ?? '';
    console.log(`model: ${model}\nseconds: ${seconds}\nreply: ${text.slice(0, 500)}`);
    break;
  } catch (error) {
    console.log(`model: ${model} failed after ${((performance.now() - started) / 1000).toFixed(1)} s (${describe(error)}); trying the next one`);
  }
}
