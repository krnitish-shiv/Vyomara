/** read_file: bounded, UTF-8 checked reads. */
import { constants as fsConstants } from 'node:fs';
import type { AppConfig } from '../../config/config.ts';
import { canonicalRoots, resolveAllowedPath } from './paths.ts';
import { checkCancelled, closeFileOnAbort, FilesystemToolError, type PathInput, publicFilesystemError, type ReadFileHandle, type ReadOutput } from './shared.ts';

export async function readFile(
  input: PathInput,
  config: AppConfig,
  signal: AbortSignal,
  openFile: (path: string, flags: number) => Promise<ReadFileHandle>,
): Promise<ReadOutput> {
  const roots = await canonicalRoots(config.filesystemAllowedRoots, signal);
  const target = await resolveAllowedPath(input.path, roots, 'file', signal, [config.dataDirectory]);
  if (target.stats.size > config.maxFileBytes) {
    throw new FilesystemToolError(
      `File is ${target.stats.size} bytes, above the ${config.maxFileBytes}-byte readable limit. Use search_text to find the relevant lines instead.`,
    );
  }

  let file;
  let removeAbortListener: (() => void) | undefined;
  try {
    file = await openFile(target.target, fsConstants.O_RDONLY | fsConstants.O_NOFOLLOW | fsConstants.O_NONBLOCK);
    removeAbortListener = closeFileOnAbort(file, signal);
    const openedStats = await file.stat();
    if (!openedStats.isFile() || openedStats.dev !== target.stats.dev || openedStats.ino !== target.stats.ino) {
      throw new FilesystemToolError('File changed while it was being opened; retry the request.');
    }
    if (openedStats.size > config.maxFileBytes) {
      throw new FilesystemToolError('File exceeds the configured maximum size.');
    }

    const buffer = Buffer.alloc(config.maxFileBytes + 1);
    let bytes = 0;
    while (bytes < buffer.length) {
      checkCancelled(signal);
      const result = await file.read(buffer, bytes, buffer.length - bytes, bytes);
      if (result.bytesRead === 0) break;
      bytes += result.bytesRead;
    }
    if (bytes > config.maxFileBytes) {
      throw new FilesystemToolError('File exceeds the configured maximum size.');
    }

    let content: string;
    try {
      content = new TextDecoder('utf-8', { fatal: true }).decode(buffer.subarray(0, bytes));
    } catch {
      throw new FilesystemToolError('File is not valid UTF-8 text.');
    }
    if (/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/u.test(content)) {
      throw new FilesystemToolError('Binary files cannot be read as text.');
    }
    return { content, bytes };
  } catch (error) {
    throw publicFilesystemError(error);
  } finally {
    removeAbortListener?.();
    if (file) {
      try {
        await file.close();
      } catch {
        // Preserve the original operation error.
      }
    }
  }
}
