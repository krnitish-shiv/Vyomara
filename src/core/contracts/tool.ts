/** Tool contracts lower layers share: the failure every tool and connector throws, and the argument schema the model sees. */
export type ToolFailureCode =
  | 'not-found'
  | 'invalid-path'
  | 'outside-root'
  | 'permission-denied'
  | 'unsupported-operation'
  | 'tool-failed';

export class ToolFailure extends Error {
  readonly code: ToolFailureCode;

  constructor(message: string, code: ToolFailureCode) {
    super(message);
    this.name = 'ToolFailure';
    this.code = code;
  }
}

export interface ToolArgumentProperty {
  readonly type: 'string' | 'integer' | 'boolean';
  readonly description?: string;
  readonly nullable?: true;
  readonly maxLength?: number;
  readonly minimum?: number;
  readonly maximum?: number;
  readonly pattern?: string;
}

export interface ToolArgumentSchema {
  readonly type: 'object';
  readonly properties: Readonly<Record<string, ToolArgumentProperty>>;
  readonly required?: readonly string[];
  readonly additionalProperties: false;
}

export interface ModelToolDefinition {
  readonly id: string;
  readonly description: string;
  readonly parameters: ToolArgumentSchema;
}
