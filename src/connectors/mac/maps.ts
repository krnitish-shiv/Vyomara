/** Apple Maps on the Mac: a maps:// link opened with `/usr/bin/open` (argument array, no shell). */
import { mapsUrl, type MapsPort, type MapsRequest } from '../../core/maps.ts';
import { runProcess, type RunProcess } from './process.ts';

export class MacMaps implements MapsPort {
  readonly #run: RunProcess;

  constructor(run: RunProcess = runProcess) {
    this.#run = run;
  }

  async open(request: MapsRequest, signal: AbortSignal): Promise<void> {
    const result = await this.#run('/usr/bin/open', [mapsUrl(request)], signal, { timeoutMs: 10_000, maxBytes: 2_000 });
    if (result.code !== 0) throw new Error('Maps could not be opened.');
  }
}
