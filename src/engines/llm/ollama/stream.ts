/** Reading Ollama response bodies with byte, character and cancellation bounds. */
import { ProviderError } from '../provider.ts';
import { isRecord, stripThinking } from './wire.ts';
export async function readBoundedBody(
  response: Response,
  maxBytes: number,
  signal: AbortSignal,
): Promise<string> {
  if (!response.body) return '';
  const reader = response.body.getReader();
  const decoder = new TextDecoder('utf-8', { fatal: true });
  let totalBytes = 0;
  let text = '';
  const cancelReader = () => {
    void reader.cancel().catch(() => undefined);
  };
  signal.addEventListener('abort', cancelReader, { once: true });
  try {
    while (true) {
      if (signal.aborted) throw new ProviderError('cancelled');
      const { done, value } = await reader.read();
      if (done) break;
      totalBytes += value.byteLength;
      if (totalBytes > maxBytes) {
        void reader.cancel().catch(() => undefined);
        throw new ProviderError('response-too-large');
      }
      text += decoder.decode(value, { stream: true });
    }
    if (signal.aborted) throw new ProviderError('cancelled');
    return text + decoder.decode();
  } finally {
    signal.removeEventListener('abort', cancelReader);
    reader.releaseLock();
  }
}

export async function readOllamaStream(
  response: Response,
  maxBytes: number,
  maxChars: number,
  signal: AbortSignal,
  onText: (text: string) => void,
): Promise<string> {
  if (!response.body) throw new ProviderError('malformed-response');
  const reader = response.body.getReader();
  const decoder = new TextDecoder('utf-8', { fatal: true });
  let totalBytes = 0;
  let pending = '';
  let content = '';
  let toolCalls: unknown;
  let done = false;
  let doneLine: Record<string, unknown> = {};
  let streamedVisible = 0;
  const cancelReader = () => {
    void reader.cancel().catch(() => undefined);
  };
  const processLine = (line: string): void => {
    if (line.trim() === '') return;
    let value: unknown;
    try {
      value = JSON.parse(line);
    } catch {
      throw new ProviderError('malformed-response');
    }
    if (!isRecord(value) || !isRecord(value.message) ||
        value.message.role !== 'assistant' ||
        typeof value.message.content !== 'string' ||
        typeof value.done !== 'boolean') {
      throw new ProviderError('malformed-response');
    }
    const text = value.message.content;
    if (content.length + text.length > maxChars) throw new ProviderError('response-too-large');
    content += text;
    // Hide inline <think> reasoning from the live preview.
    if (text !== '' && !/<think>(?![\s\S]*<\/think>)/u.test(content)) {
      const visible = stripThinking(content);
      if (visible.length > streamedVisible) {
        onText(visible.slice(streamedVisible));
        streamedVisible = visible.length;
      }
    }
    if (Object.hasOwn(value.message, 'tool_calls')) {
      if (!Array.isArray(value.message.tool_calls)) throw new ProviderError('malformed-response');
      // Ollama may stream several tool calls across chunks; keep all of them.
      toolCalls = [...(Array.isArray(toolCalls) ? toolCalls : []), ...value.message.tool_calls];
    }
    if (value.done) doneLine = value;
    done ||= value.done;
  };
  signal.addEventListener('abort', cancelReader, { once: true });
  try {
    while (true) {
      if (signal.aborted) throw new ProviderError('cancelled');
      const { done: ended, value } = await reader.read();
      if (ended) break;
      totalBytes += value.byteLength;
      if (totalBytes > maxBytes) {
        void reader.cancel().catch(() => undefined);
        throw new ProviderError('response-too-large');
      }
      pending += decoder.decode(value, { stream: true });
      let newline = pending.indexOf('\n');
      while (newline !== -1) {
        processLine(pending.slice(0, newline));
        pending = pending.slice(newline + 1);
        newline = pending.indexOf('\n');
      }
    }
    pending += decoder.decode();
    if (pending.trim() !== '') processLine(pending);
    if (signal.aborted) throw new ProviderError('cancelled');
    if (!done) throw new ProviderError('malformed-response');
    if (content.trim() === '' && toolCalls === undefined) throw new ProviderError('malformed-response');
    const { prompt_eval_count, eval_count, prompt_eval_duration, eval_duration } = doneLine;
    return JSON.stringify({
      prompt_eval_count, eval_count, prompt_eval_duration, eval_duration,
      message: {
        role: 'assistant',
        content,
        ...(toolCalls === undefined ? {} : { tool_calls: toolCalls }),
      },
    });
  } catch (error) {
    if (error instanceof ProviderError) throw error;
    if (signal.aborted) throw new ProviderError('cancelled');
    throw new ProviderError('malformed-response');
  } finally {
    signal.removeEventListener('abort', cancelReader);
    reader.releaseLock();
  }
}
