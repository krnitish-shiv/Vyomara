/**
 * make_image (desk 9 Kala, phase 3): a picture from a prompt with the local
 * image engine, approved first, saved under ~/Pictures/Vyomara. Registered
 * only when an image engine is configured, so the twins never claim to make
 * pictures they cannot.
 */
import { mkdir } from 'node:fs/promises';
import { homedir } from 'node:os';
import { join } from 'node:path';
import type { ImageEnginePort } from '../../core/image.ts';
import { ToolFailure, type Tool, type ToolRegistry } from '../contracts.ts';
import type { ActionApprovalPort } from '../actions/index.ts';

const SIZES: Readonly<Record<string, readonly [number, number]>> = { square: [1024, 1024], portrait: [768, 1024], landscape: [1024, 768] };

interface ImageInput {
  readonly prompt: string;
  readonly shape?: string;
}

function inputError(value: unknown): string | undefined {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return 'Arguments must be a JSON object.';
  const record = value as Record<string, unknown>;
  if (Object.keys(record).some(key => key !== 'prompt' && key !== 'shape')) return 'Use only prompt and shape.';
  if (typeof record.prompt !== 'string' || record.prompt.trim().length < 3 || record.prompt.length > 800) return 'prompt must describe the picture (3–800 characters).';
  if (record.shape !== undefined && (typeof record.shape !== 'string' || !(record.shape in SIZES))) return 'shape must be square, portrait or landscape.';
  return undefined;
}

export function registerImageTool(registry: ToolRegistry, engine: ImageEnginePort, approval: ActionApprovalPort, folder = join(homedir(), 'Pictures', 'Vyomara')): void {
  const tool: Tool<ImageInput, Record<string, unknown>> = {
    id: 'make_image',
    effect: 'launch',
    description: 'Make a picture on this Mac with the local image engine (after approval; takes about a minute and much memory, so ask only when the owner wants a picture). prompt: a detailed English description; shape: square, portrait or landscape. Returns the saved file path.',
    parameters: {
      type: 'object',
      properties: {
        prompt: { type: 'string', description: 'What the picture shows, in detail (English works best).', maxLength: 800 },
        shape: { type: 'string', description: 'square (default), portrait or landscape.', maxLength: 10 },
      },
      required: ['prompt'],
      additionalProperties: false,
    },
    validateInput: (value): value is ImageInput => inputError(value) === undefined,
    inputError,
    validateOutput: (value): value is Record<string, unknown> => typeof value === 'object' && value !== null && typeof (value as { status?: unknown }).status === 'string',
    async run(input, signal) {
      const prompt = input.prompt.trim();
      const shape = input.shape ?? 'square';
      const [width, height] = SIZES[shape] ?? SIZES.square!;
      const detail = `Make a ${shape} picture with ${engine.name} (about a minute; other models pause): ${JSON.stringify(prompt.length > 100 ? `${prompt.slice(0, 100)}…` : prompt)}`;
      if (!(await approval.request({ kind: 'system', action: 'make_image', detail }, signal))) return { status: 'rejected', detail };
      await mkdir(folder, { recursive: true });
      const output = join(folder, `vyomara-${new Date().toISOString().replace(/[:.]/gu, '-')}.png`);
      try {
        await engine.generate({ prompt, width, height, output }, signal);
      } catch {
        throw new ToolFailure(`The image engine (${engine.name}) could not make the picture. Check that it is installed (pip install mflux) and try again.`, 'tool-failed');
      }
      return { status: 'done', path: output, detail: `Picture saved: ${output}` };
    },
  };
  registry.register(tool);
}
