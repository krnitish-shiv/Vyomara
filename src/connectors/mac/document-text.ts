/**
 * Plain text out of PDFs and word-processor files, on this Mac only (file
 * knowledge index, spec §4.3). PDFs go through Apple's PDFKit in a JXA script;
 * .docx/.doc/.rtf/.odt through `textutil`. No network, no new dependency. The
 * path is passed as an argument, never spliced into script text. Output is
 * capped in the script and by `maxBuffer`; any failure means "no text".
 */
import { execFile } from 'node:child_process';

export type DocumentKind = 'pdf' | 'word';

/** One document gets this long before it is skipped. */
export const DOCUMENT_TIMEOUT_MS = 20_000;

/** Reads a document's text (at most `maxChars`); rejects when it cannot. */
export type DocumentTextReader = (path: string, kind: DocumentKind, maxChars: number, signal: AbortSignal) => Promise<string>;

/** PDFKit's text for the whole document, cut in the script so a huge PDF never fills the pipe. */
const PDF_SCRIPT = `ObjC.import('PDFKit');
function run(argv) {
  const doc = $.PDFDocument.alloc.initWithURL($.NSURL.fileURLWithPath(argv[0]));
  if (!doc || doc.isNil() || doc.isLocked) return '';
  const text = doc.string;
  if (!text || text.isNil()) return '';
  return text.js.slice(0, Number(argv[1]));
}`;

function run(file: string, args: readonly string[], maxChars: number, signal: AbortSignal): Promise<string> {
  return new Promise((resolve, reject) => {
    execFile(file, [...args], {
      timeout: DOCUMENT_TIMEOUT_MS,
      // UTF-8 is at most 4 bytes a character; a little room for the trailing newline.
      maxBuffer: maxChars * 4 + 1_024,
      encoding: 'utf8',
      signal,
    }, (error, stdout) => {
      if (error) reject(new Error('The document text could not be read.'));
      else resolve(stdout.slice(0, maxChars));
    });
  });
}

/** The Mac reader: PDFKit for PDFs, textutil for the rest. Off the Mac every document is refused. */
export const readDocumentText: DocumentTextReader = async (path, kind, maxChars, signal) => {
  if (process.platform !== 'darwin') throw new Error('Documents are read only on macOS.');
  if (kind === 'pdf') return run('/usr/bin/osascript', ['-l', 'JavaScript', '-e', PDF_SCRIPT, path, String(maxChars)], maxChars, signal);
  return run('/usr/bin/textutil', ['-convert', 'txt', '-encoding', 'UTF-8', '-stdout', path], maxChars, signal);
};
