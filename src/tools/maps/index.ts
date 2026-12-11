/**
 * open_maps: Apple Maps with directions or a search (spec §6 Doot layer, desk
 * 7 Yatra). Opening an app is approved like open_application: the "Open
 * Maps" card, and its "Always allow Maps" grant covers later calls. Vyomara
 * cannot see what Maps shows. The Mac side is connectors/mac/maps.ts.
 */
import { ToolFailure, type Tool, type ToolRegistry } from '../contracts.ts';
import type { ActionApprovalPort, ApprovalMemory } from '../actions/index.ts';
import { describeMapsRequest, type MapsPort, type MapsRequest, type TravelMode } from '../../core/maps.ts';

export type { MapsPort, MapsRequest, TravelMode } from '../../core/maps.ts';

const MAPS_APP = 'Maps';
const ACTIONS = ['directions', 'search'];
const MODES: readonly TravelMode[] = ['driving', 'walking', 'transit'];
const KEYS = ['action', 'from', 'to', 'mode', 'query'];
const MAX_PLACE = 200;

interface MapsInput {
  readonly action: string;
  readonly from?: string;
  readonly to?: string;
  readonly mode?: string;
  readonly query?: string;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function dropNulls(value: unknown): unknown {
  if (!isRecord(value)) return value;
  return Object.fromEntries(Object.entries(value).filter(([, item]) => item !== null && item !== undefined && item !== ''));
}

const isPlace = (value: unknown): value is string =>
  typeof value === 'string' && value.trim() !== '' && value.length <= MAX_PLACE && !/\p{Cc}/u.test(value);

function inputError(value: unknown): string | undefined {
  if (!isRecord(value)) return 'Arguments must be a JSON object.';
  if (Object.keys(value).some(key => !KEYS.includes(key))) return `Use only ${KEYS.join(', ')}.`;
  if (typeof value.action !== 'string' || !ACTIONS.includes(value.action)) return 'action must be directions or search.';
  if (value.action === 'directions') {
    if (!isPlace(value.to)) return `directions needs to: the destination, one line, 1–${MAX_PLACE} characters.`;
    if (value.from !== undefined && !isPlace(value.from)) return `from must be one line, 1–${MAX_PLACE} characters (leave it out for the current location).`;
    if (value.mode !== undefined && !MODES.includes(value.mode as TravelMode)) return 'mode must be driving, walking, or transit.';
    if (value.query !== undefined) return 'query is only for search.';
  } else {
    if (!isPlace(value.query)) return `search needs query, e.g. "petrol pump near Hebbal", 1–${MAX_PLACE} characters.`;
    if (value.from !== undefined || value.to !== undefined || value.mode !== undefined) return 'from, to, and mode are only for directions.';
  }
  return undefined;
}

export function mapsRequestFor(input: MapsInput): MapsRequest {
  if (input.action === 'search') return { kind: 'search', query: input.query!.trim() };
  return {
    kind: 'directions',
    to: input.to!.trim(),
    mode: (input.mode as TravelMode | undefined) ?? 'driving',
    ...(input.from === undefined ? {} : { from: input.from.trim() }),
  };
}

export function registerMapsTool(registry: ToolRegistry, maps: MapsPort, approval: ActionApprovalPort, approvalMemory?: ApprovalMemory): void {
  const tool: Tool<MapsInput, Record<string, unknown>> = {
    id: 'open_maps',
    effect: 'launch',
    description: 'Show the owner a route or a place in Apple Maps (after approval). directions: to, optional from (default: current location), mode driving, walking, or transit. search: query, e.g. "chai near Connaught Place". You cannot see what Maps shows, so for times and fares answer from web tools; use this when the owner wants the map opened.',
    parameters: {
      type: 'object',
      properties: {
        action: { type: 'string', description: 'directions or search.', maxLength: 10 },
        from: { type: 'string', description: 'directions: start place (optional).', maxLength: MAX_PLACE },
        to: { type: 'string', description: 'directions: destination.', maxLength: MAX_PLACE },
        mode: { type: 'string', description: 'directions: driving (default), walking, or transit.', maxLength: 8 },
        query: { type: 'string', description: 'search: what and where to look for.', maxLength: MAX_PLACE },
      },
      required: ['action'],
      additionalProperties: false,
    },
    normalizeInput: dropNulls,
    validateInput: (value): value is MapsInput => inputError(value) === undefined,
    inputError,
    validateOutput: (value): value is Record<string, unknown> => isRecord(value) && typeof value.status === 'string',
    async run(input, signal) {
      const request = mapsRequestFor(input);
      const shows = describeMapsRequest(request);
      const remembered = approvalMemory?.hasGrant({ kind: 'app', application: MAPS_APP }) === true;
      const approved = remembered || await approval.request({ kind: 'application', application: MAPS_APP, target: shows }, signal);
      if (!approved) return { status: 'rejected', action: request.kind };
      if (approved === 'always') approvalMemory?.grant({ kind: 'app', application: MAPS_APP });
      try {
        await maps.open(request, signal);
      } catch {
        if (signal.aborted) throw new ToolFailure('Cancelled.', 'tool-failed');
        throw new ToolFailure('Maps could not be opened on this Mac.', 'tool-failed');
      }
      return { status: 'opened', action: request.kind, shows, approval: remembered ? 'remembered' : 'user' };
    },
  };
  registry.register(tool);
}
