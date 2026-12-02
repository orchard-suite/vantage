/** A token as HTTP defines one (RFC 9110): what a media type's type and subtype are made of. */
const TOKEN = "[!#$%&'*+.^_`|~0-9a-z-]+";
const MEDIA_TYPE = new RegExp(`^${TOKEN}/${TOKEN}$`);

/** The type every file falls back to when its own is missing or unusable. */
export const OCTET_STREAM = 'application/octet-stream';

/**
 * A file's media type, safe for a Content-Type header: the bare `type/subtype`
 * without parameters, lower-cased. A tracker may hand over anything here, such
 * as a mail attachment's whole folded MIME header; what is not a media type
 * falls back to octet-stream.
 */
export function mediaType(raw: string | undefined): string {
  if (!raw) return OCTET_STREAM;
  const bare = raw.split(';', 1)[0]!.replace(/[\s\u0000-\u001f\u007f]+/g, '').toLowerCase();
  return MEDIA_TYPE.test(bare) ? bare : OCTET_STREAM;
}
