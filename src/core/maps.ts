/**
 * Apple Maps (spec §6, Doot layer, desk 7 Yatra): directions or a search,
 * opened in Maps for the owner. The port the open_maps tool uses and the Mac
 * connector implements, plus the pure maps:// link builder. Layer 0.
 */

export type TravelMode = 'driving' | 'walking' | 'transit';

export type MapsRequest =
  /** Without `from`, Maps starts at the current location. */
  | { readonly kind: 'directions'; readonly from?: string; readonly to: string; readonly mode: TravelMode }
  | { readonly kind: 'search'; readonly query: string };

export interface MapsPort {
  open(request: MapsRequest, signal: AbortSignal): Promise<void>;
}

const DIRFLG: Readonly<Record<TravelMode, string>> = { driving: 'd', walking: 'w', transit: 'r' };

/** maps://?saddr=…&daddr=…&dirflg=d, or maps://?q=… (every value URL-encoded). */
export function mapsUrl(request: MapsRequest): string {
  if (request.kind === 'search') return `maps://?q=${encodeURIComponent(request.query)}`;
  const from = request.from === undefined ? '' : `saddr=${encodeURIComponent(request.from)}&`;
  return `maps://?${from}daddr=${encodeURIComponent(request.to)}&dirflg=${DIRFLG[request.mode]}`;
}

/** What the approval card says Maps will show. */
export function describeMapsRequest(request: MapsRequest): string {
  if (request.kind === 'search') return `a search for “${request.query}”`;
  return `${request.mode} directions to “${request.to}”${request.from === undefined ? ' from your current location' : ` from “${request.from}”`}`;
}
