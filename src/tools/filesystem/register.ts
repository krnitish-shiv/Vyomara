/** Registers the filesystem tools with the registry. */
import { lstat, open, opendir, readFile as readRawFile } from 'node:fs/promises';
import type { AppConfig } from '../../config/config.ts';
import type { FileOperationApprovalPort, FileOperationKind, FileOperationRequest } from '../../desktop/contracts.ts';
import { ToolFailure, type ToolRegistry } from '../contracts.ts';
import { listDirectory } from './list.ts';
import { type EditFileInput, isListOutput, isOperationOutput, isReadFileOutput, isSearchOutput, isTextSearchOutput, isTreeOutput, type MultiEditInput, type NotebookInput, parseEdits, type ReadFileInput, type ReadFileOutput, readFileWindow } from './outputs.ts';
import { resolveSafeFilesystemPath } from './paths.ts';
import { readFile } from './read.ts';
import { BINARY_CONTROL_CHARACTERS, defineTool, PATH_PROPERTY } from './schema.ts';
import { searchFilesystem } from './search.ts';
import type { FilesystemToolOperations, ListInput, ListOutput, OperationOutput, PathInput, SearchInput, SearchOutput, TreeInput, TreeOutput } from './shared.ts';
import { searchText, type TextSearchInput, type TextSearchOutput } from './text-search.ts';
import { directoryTree } from './tree.ts';

// ---------------------------------------------------------------------------
// Registration
// ---------------------------------------------------------------------------

export function registerFilesystemTools(
  registry: ToolRegistry,
  config: AppConfig,
  operations: FilesystemToolOperations = {},
  approval?: FileOperationApprovalPort,
): void {
  const openDirectory = operations.openDirectory ?? (path => opendir(path));
  const openFile = operations.openFile ?? ((path, flags) => open(path, flags));

  registry.register(defineTool<ListInput, ListOutput>({
    id: 'list_directory',
    effect: 'read',
    description: 'List the direct children (files and folders) of one directory. Not recursive; use directory_tree for nested structure.',
    parameters: {
      type: 'object',
      properties: {
        path: { ...PATH_PROPERTY, description: 'Absolute directory path.' },
        maxEntries: { type: 'integer', description: 'Optional maximum entries.', minimum: 1, maximum: config.maxDirectoryEntries },
      },
      required: ['path'],
      additionalProperties: false,
    },
    validateOutput: isListOutput,
    run: (input, signal) => listDirectory(input, config, signal, openDirectory),
  }));

  registry.register(defineTool<TreeInput, TreeOutput>({
    id: 'directory_tree',
    effect: 'read',
    description: 'Show the recursive file/folder structure under a directory (e.g. a project root). Dependency and build folders such as node_modules, .git, and dist are listed but not expanded ("collapsed").',
    parameters: {
      type: 'object',
      properties: {
        path: { ...PATH_PROPERTY, description: 'Absolute directory path.' },
        maxDepth: { type: 'integer', description: `Optional depth (default ${config.maxTreeDepth}).`, minimum: 1, maximum: config.maxTreeDepth },
        maxEntries: { type: 'integer', description: 'Optional maximum entries.', minimum: 1, maximum: config.maxDirectoryEntries },
      },
      required: ['path'],
      additionalProperties: false,
    },
    validateOutput: isTreeOutput,
    run: (input, signal) => directoryTree(input, config, signal, openDirectory),
  }));

  registry.register(defineTool<ReadFileInput, ReadFileOutput>({
    id: 'read_file',
    effect: 'read',
    description: 'Read a UTF-8 text file. Returns up to ~800 lines starting at `offset` (1-based line number) plus startLine, endLine, totalLines, and truncated. For long files, call again with offset = endLine + 1.',
    parameters: {
      type: 'object',
      properties: {
        path: { ...PATH_PROPERTY, description: 'Absolute file path.' },
        offset: { type: 'integer', description: 'Optional 1-based line number to start from.', minimum: 1 },
        limit: { type: 'integer', description: 'Optional maximum number of lines (up to 2000).', minimum: 1, maximum: 2_000 },
      },
      required: ['path'],
      additionalProperties: false,
    },
    validateOutput: isReadFileOutput,
    async run(input, signal) {
      const file = await readFile(input, config, signal, openFile);
      return readFileWindow(file.content, input.offset, input.limit, config.maxToolOutputChars);
    },
  }));

  registry.register(defineTool<SearchInput, SearchOutput>({
    id: 'find_files',
    effect: 'read',
    description: 'Find files or folders by name anywhere on this Mac. `query` is a case-insensitive name fragment ("vyomara") or a glob ("*.test.ts"). Give `path` to search inside one folder; omit it to search the whole machine (home and project folders first). Dependency folders like node_modules are skipped.',
    parameters: {
      type: 'object',
      properties: {
        query: { type: 'string', description: 'Name fragment or glob pattern.', maxLength: 256 },
        path: { ...PATH_PROPERTY, description: 'Optional absolute folder to search in.' },
        maxEntries: { type: 'integer', description: 'Optional maximum matches.', minimum: 1, maximum: config.maxDirectoryEntries },
      },
      required: ['query'],
      additionalProperties: false,
    },
    extraCheck: input => input.query.trim() === '' ? 'query must not be empty.' : undefined,
    validateOutput: isSearchOutput,
    run: (input, signal) => searchFilesystem({ ...input, query: input.query.trim() }, config, signal, openDirectory),
  }));

  registry.register(defineTool<TextSearchInput, TextSearchOutput>({
    id: 'search_text',
    effect: 'read',
    description: 'Search file contents (like grep) under a folder or in one file. `pattern` is a regular expression (falls back to literal text). Optional `glob` filters file names, e.g. "*.ts". Returns matching lines with path and line number. Skips binary files and dependency folders.',
    parameters: {
      type: 'object',
      properties: {
        pattern: { type: 'string', description: 'Regular expression or literal text to find.', maxLength: 1_000 },
        path: { ...PATH_PROPERTY, description: 'Absolute folder (or file) to search.' },
        glob: { type: 'string', description: 'Optional file-name glob, e.g. "*.tsx".', maxLength: 256 },
        ignore_case: { type: 'boolean', description: 'Optional case-insensitive search.' },
        max_results: { type: 'integer', description: 'Optional maximum matching lines (default 100).', minimum: 1, maximum: 500 },
      },
      required: ['pattern', 'path'],
      additionalProperties: false,
    },
    extraCheck: input => input.pattern === '' ? 'pattern must not be empty.' : undefined,
    validateOutput: isTextSearchOutput,
    run: (input, signal) => searchText(input, config, signal, openDirectory),
  }));

  if (!approval) return;

  const contentMaximum = Math.min(config.maxFileBytes, config.maxToolInputChars);
  registry.register(defineTool<{ readonly path: string; readonly content: string }, OperationOutput>({
    id: 'write_file',
    effect: 'propose',
    description: 'Create a new file, or completely replace an existing file, with `content`. Prefer edit_file for changes to existing files. The user reviews the change before it is written.',
    parameters: {
      type: 'object',
      properties: {
        path: { ...PATH_PROPERTY, description: 'Absolute file path.' },
        content: { type: 'string', description: 'The complete file content.', maxLength: contentMaximum },
      },
      required: ['path', 'content'],
      additionalProperties: false,
    },
    extraCheck: input => BINARY_CONTROL_CHARACTERS.test(input.content)
      ? 'content must be text without binary control characters.'
      : undefined,
    validateOutput: isOperationOutput,
    async run(input, signal) {
      let exists = false;
      try {
        await lstat(input.path);
        exists = true;
      } catch {
        exists = false;
      }
      const operation: FileOperationKind = exists ? 'edit-file' : 'create-file';
      const request: FileOperationRequest = { operation, path: input.path, content: input.content };
      const result = await approval.request(request, signal);
      return { ...result, operation, path: input.path };
    },
  }));

  registry.register(defineTool<EditFileInput, OperationOutput>({
    id: 'edit_file',
    effect: 'propose',
    description: 'Edit an existing file by replacing `old_text` with `new_text`. `old_text` must be copied exactly from the file (same whitespace and indentation) and must match exactly once unless `replace_all` is true; include a few surrounding lines to make it unique. Read the file first. The user reviews a diff before it is applied.',
    parameters: {
      type: 'object',
      properties: {
        path: { ...PATH_PROPERTY, description: 'Absolute path of the existing file.' },
        old_text: { type: 'string', description: 'Exact existing text to replace.', maxLength: contentMaximum },
        new_text: { type: 'string', description: 'Replacement text.', maxLength: contentMaximum },
        replace_all: { type: 'boolean', description: 'Optional: replace every occurrence.' },
      },
      required: ['path', 'old_text', 'new_text'],
      additionalProperties: false,
    },
    extraCheck: input => input.old_text === ''
      ? 'old_text must not be empty. Use write_file to create a file.'
      : input.old_text === input.new_text
        ? 'old_text and new_text are identical; there is nothing to change.'
        : BINARY_CONTROL_CHARACTERS.test(input.new_text)
          ? 'new_text must be text without binary control characters.'
          : undefined,
    validateOutput: isOperationOutput,
    async run(input, signal) {
      const request: FileOperationRequest = {
        operation: 'edit-file',
        path: input.path,
        replacement: {
          find: input.old_text,
          replace: input.new_text,
          ...(input.replace_all === true ? { all: true } : {}),
        },
      };
      const result = await approval.request(request, signal);
      return { ...result, operation: 'edit-file', path: input.path };
    },
  }));

  // Several edits to one file in one review: fewer steps, and the user sees one diff.
  const multiEdit = defineTool<MultiEditInput, OperationOutput>({
    id: 'multi_edit',
    effect: 'propose',
    description: 'Make several edits to ONE existing file at once, reviewed as a single diff. `edits` is a JSON array of {"old_text": "...", "new_text": "...", "replace_all": false}; they are applied in order, each to the result of the previous one, and each old_text must match exactly once (copy it exactly from read_file). Prefer this over several edit_file calls on the same file.',
    parameters: {
      type: 'object',
      properties: {
        path: { ...PATH_PROPERTY, description: 'Absolute path of the existing file.' },
        edits: { type: 'string', description: 'JSON array of {"old_text","new_text","replace_all"?} objects, 1-20 edits.', maxLength: contentMaximum },
      },
      required: ['path', 'edits'],
      additionalProperties: false,
    },
    extraCheck: input => parseEdits(input.edits).error,
    validateOutput: isOperationOutput,
    async run(input, signal) {
      const { edits } = parseEdits(input.edits);
      const result = await approval.request({
        operation: 'edit-file',
        path: input.path,
        replacements: (edits ?? []).map(edit => ({ find: edit.old_text, replace: edit.new_text, ...(edit.replace_all === true ? { all: true as const } : {}) })),
      }, signal);
      return { ...result, operation: 'edit-file', path: input.path };
    },
  });
  // Models often send the edits as a real JSON array; accept that too.
  const normalizeMultiEdit = multiEdit.normalizeInput;
  registry.register({
    ...multiEdit,
    normalizeInput: value => {
      const record = typeof value === 'object' && value !== null && !Array.isArray(value) ? value as Record<string, unknown> : undefined;
      const withText = record && Array.isArray(record.edits) ? { ...record, edits: JSON.stringify(record.edits) } : value;
      return normalizeMultiEdit ? normalizeMultiEdit(withText) : withText;
    },
  });

  // Jupyter notebooks are JSON; edit one cell and review the whole notebook as a diff.
  registry.register(defineTool<NotebookInput, OperationOutput>({
    id: 'notebook_edit',
    effect: 'propose',
    description: 'Edit a Jupyter notebook (.ipynb) cell: action "replace" (default) sets cell `cell` (0-based) to `source`, "insert" adds a new cell before index `cell` (use the cell count to append), "delete" removes it. cell_type is "code" (default) or "markdown". Read the notebook with read_file first. The user reviews the change.',
    parameters: {
      type: 'object',
      properties: {
        path: { ...PATH_PROPERTY, description: 'Absolute path of the .ipynb file.' },
        cell: { type: 'integer', description: '0-based cell index.', minimum: 0, maximum: 10_000 },
        source: { type: 'string', description: 'New cell source (not needed for delete).', maxLength: contentMaximum },
        action: { type: 'string', description: '"replace" (default), "insert", or "delete".', maxLength: 7 },
        cell_type: { type: 'string', description: '"code" (default) or "markdown".', maxLength: 8 },
      },
      required: ['path', 'cell'],
      additionalProperties: false,
    },
    extraCheck: input => !input.path.endsWith('.ipynb')
      ? 'notebook_edit only edits .ipynb files; use edit_file for other files.'
      : input.action !== undefined && !['replace', 'insert', 'delete'].includes(input.action)
        ? 'action must be replace, insert, or delete.'
        : input.cell_type !== undefined && input.cell_type !== 'code' && input.cell_type !== 'markdown'
          ? 'cell_type must be code or markdown.'
          : (input.action ?? 'replace') !== 'delete' && input.source === undefined
            ? 'source is required to replace or insert a cell.'
            : undefined,
    validateOutput: isOperationOutput,
    async run(input, signal) {
      const file = (await resolveSafeFilesystemPath(input.path, config, 'file', signal)).target;
      let notebook: { cells?: unknown[]; [key: string]: unknown };
      try {
        notebook = JSON.parse(await readRawFile(file, 'utf8')) as typeof notebook;
      } catch {
        throw new ToolFailure('The notebook is not valid JSON.', 'tool-failed');
      }
      const cells = Array.isArray(notebook.cells) ? [...notebook.cells] : undefined;
      if (!cells) throw new ToolFailure('The notebook has no cells list.', 'tool-failed');
      const action = input.action ?? 'replace';
      const limit = action === 'insert' ? cells.length : cells.length - 1;
      if (input.cell > limit) throw new ToolFailure(`cell must be between 0 and ${limit} (the notebook has ${cells.length} cells).`, 'not-found');
      const lines = (input.source ?? '').split(/(?<=\n)/u);
      const type = input.cell_type ?? (action === 'replace' && typeof (cells[input.cell] as { cell_type?: unknown })?.cell_type === 'string' ? (cells[input.cell] as { cell_type: string }).cell_type : 'code');
      const fresh = type === 'markdown'
        ? { cell_type: 'markdown', metadata: {}, source: lines }
        : { cell_type: 'code', execution_count: null, metadata: {}, outputs: [], source: lines };
      if (action === 'delete') cells.splice(input.cell, 1);
      else if (action === 'insert') cells.splice(input.cell, 0, fresh);
      else cells[input.cell] = { ...(cells[input.cell] as object), ...fresh, ...(type === 'code' ? { outputs: [], execution_count: null } : {}) };
      const content = `${JSON.stringify({ ...notebook, cells }, null, 1)}\n`;
      const result = await approval.request({ operation: 'edit-file', path: input.path, content }, signal);
      return { ...result, operation: 'edit-file', path: input.path };
    },
  }));

  registry.register(defineTool<PathInput, OperationOutput>({
    id: 'create_directory',
    effect: 'propose',
    description: 'Create one new folder inside an existing parent folder. The user approves it first.',
    parameters: {
      type: 'object',
      properties: { path: { ...PATH_PROPERTY, description: 'Absolute path of the new folder.' } },
      required: ['path'],
      additionalProperties: false,
    },
    validateOutput: isOperationOutput,
    async run(input, signal) {
      const result = await approval.request({ operation: 'create-directory', path: input.path }, signal);
      return { ...result, operation: 'create-directory', path: input.path };
    },
  }));

  registry.register(defineTool<PathInput, OperationOutput>({
    id: 'delete_path',
    effect: 'propose',
    description: 'Move one file or folder to the macOS Trash. The user must type DELETE to confirm each item.',
    parameters: {
      type: 'object',
      properties: { path: { ...PATH_PROPERTY, description: 'Absolute path of the file or folder.' } },
      required: ['path'],
      additionalProperties: false,
    },
    validateOutput: isOperationOutput,
    async run(input, signal) {
      const result = await approval.request({ operation: 'delete', path: input.path }, signal);
      return { ...result, operation: 'delete', path: input.path };
    },
  }));
}
