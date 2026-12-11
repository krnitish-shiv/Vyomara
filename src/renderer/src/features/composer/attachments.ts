/** Pictures attached to a message: limits and reading a file as base64 for a vision model. */
export interface Attachment {
  readonly id: string;
  readonly name: string;
  /** Base64 without the data: prefix, as sent to the model. */
  readonly base64: string;
  readonly dataUrl: string;
}

export const MAX_ATTACHMENTS = 4;
export const MAX_ATTACHMENT_BYTES = 10 * 1024 * 1024;

export function readImage(file: File): Promise<Attachment> {
  return new Promise((resolve, reject) => {
    if (!/^image\/(?:png|jpeg|webp|gif)$/u.test(file.type)) {
      reject(new Error('Only PNG, JPEG, WebP, or GIF pictures can be attached.'));
      return;
    }
    if (file.size > MAX_ATTACHMENT_BYTES) {
      reject(new Error('Pictures must be under 10 MB.'));
      return;
    }
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('The picture could not be read.'));
    reader.onload = () => {
      const dataUrl = String(reader.result);
      resolve({ id: crypto.randomUUID(), name: file.name || 'pasted picture', base64: dataUrl.slice(dataUrl.indexOf(',') + 1), dataUrl });
    };
    reader.readAsDataURL(file);
  });
}
