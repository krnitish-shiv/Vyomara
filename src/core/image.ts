/** The image engine port (spec §9.1 "Image", phase 3): a picture from a prompt, written to a file. Layer 0. */
export interface ImageRequest {
  readonly prompt: string;
  readonly width: number;
  readonly height: number;
  /** Where the PNG goes. */
  readonly output: string;
}

export interface ImageEnginePort {
  readonly name: string;
  generate(request: ImageRequest, signal: AbortSignal): Promise<void>;
}
