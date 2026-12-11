/** Public API of the file knowledge index (spec §4.3). Storage is `storage/file-index.ts`. */
export { chunkText, tidyText, CHUNK_MAX_CHARS, CHUNK_MIN_CHARS, CHUNK_OVERLAP_CHARS, type ChunkResult } from './chunk.ts';
export {
  approvedFolders, DOCUMENT_EXTENSIONS, FILE_INDEX_LIMITS, fileKindOf, indexFileFolders, searchFileChunks, skippedDirectory,
  TEXT_EXTENSIONS, withoutSecretLines,
  type FileIndexLimits, type FileIndexOptions, type FileIndexRun, type FileKind, type FileSearchHit, type FolderCheck,
} from './files.ts';
export { FileIndexStore, type FileChunk, type FileIndexStats, type IndexedFile } from '../../storage/file-index.ts';
