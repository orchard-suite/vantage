/**
 * The files a message carries (VANR-316): what one is, and what the model
 * reads it as. The app and the server both import it through the chat's
 * contract, so it imports nothing.
 */

/**
 * A file sent with a message: stored in the hub under its conversation, named
 * by its bytes' hash and its kind's extension, and handed to the model as a
 * picture or a document. It goes with the conversation.
 */
export interface SproutAttachment {
  readonly id: string;
  readonly name: string;
  readonly mimeType: string;
  readonly size: number;
}

/** What the model reads a file as: a picture, a PDF, or plain text. */
export type AttachmentKind = 'image' | 'pdf' | 'text';

/** The types the model reads as pictures. */
export const ATTACHMENT_IMAGE_TYPES: readonly string[] = ['image/png', 'image/jpeg', 'image/gif', 'image/webp'];
/** Each kind's largest file, in bytes: the model's own limit for a picture, and a size a turn carries for the rest. */
export const ATTACHMENT_MAX_BYTES: Readonly<Record<AttachmentKind, number>> = { image: 5 * 1024 * 1024, pdf: 20 * 1024 * 1024, text: 1024 * 1024 };
export const ATTACHMENTS_PER_MESSAGE = 10;
/** Kinds of text the model reads as they are, beyond `text/*`. */
const TEXT_TYPES: ReadonlySet<string> = new Set(['application/json', 'application/xml', 'application/yaml', 'application/x-yaml', 'application/toml', 'application/javascript', 'application/typescript', 'application/sql', 'application/x-sh']);
/** Names that are text whatever type the browser gave them. */
const TEXT_NAME = /\.(txt|md|markdown|csv|tsv|json|jsonl|ya?ml|toml|xml|html?|css|scss|js|jsx|mjs|cjs|ts|tsx|py|rb|go|rs|java|kt|cs|c|h|cpp|hpp|swift|php|sh|bash|zsh|ps1|sql|tf|hcl|ini|cfg|conf|env\.example|log|diff|patch)$/i;
const IMAGE_BY_NAME: Readonly<Record<string, string>> = { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp' };

/** A file's type as the hub keeps it: the browser's, or a guess from its name when the browser gave none. */
export function attachmentType(name: string, type: string): string {
  const given = type.split(';', 1)[0]!.trim().toLowerCase();
  if (given !== '' && given !== 'application/octet-stream') return given;
  const ext = name.slice(name.lastIndexOf('.') + 1).toLowerCase();
  if (IMAGE_BY_NAME[ext]) return IMAGE_BY_NAME[ext];
  if (ext === 'pdf') return 'application/pdf';
  return TEXT_NAME.test(name) ? 'text/plain' : given;
}

/** How the model reads a file of this name and type, or nothing when it cannot. */
export function attachmentKind(name: string, type: string): AttachmentKind | undefined {
  const t = attachmentType(name, type);
  if (ATTACHMENT_IMAGE_TYPES.includes(t)) return 'image';
  if (t === 'application/pdf') return 'pdf';
  if (t.startsWith('text/') || TEXT_TYPES.has(t) || TEXT_NAME.test(name)) return 'text';
  return undefined;
}
