/**
 * Eval candidates from the owner's 👎 (code-organisation §5.3, spec §12): every
 * reply rated down in the app, with the request, the reply and the owner's
 * note, written to `eval-candidates.json` in the data folder (private; never
 * in the repo). Review them, then turn the useful ones into eval cases.
 *
 *   pnpm eval:candidates                 # the configured data folder (VYOM_DATA_DIR)
 */
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { loadConfig } from '../src/config/config.ts';
import { FeedbackStore } from '../src/storage/feedback.ts';

const { dataDirectory } = loadConfig(process.env);
const store = new FeedbackStore(dataDirectory);
try {
  const candidates = store.candidates();
  const file = join(dataDirectory, 'eval-candidates.json');
  writeFileSync(file, `${JSON.stringify({ format: 'vyomara-eval-candidates', version: 1, exportedAt: new Date().toISOString(), candidates }, null, 2)}\n`, { mode: 0o600 });
  console.log(`${candidates.length} eval candidate${candidates.length === 1 ? '' : 's'} (replies rated 👎) written to ${file}`);
} finally {
  store.close();
}
