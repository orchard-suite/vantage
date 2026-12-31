/** Errors a route throws to answer with a status; the app turns them into JSON. */
export class HttpError extends Error {
  constructor(
    readonly status: number,
    message: string,
    readonly details?: Record<string, unknown>,
  ) {
    super(message);
    this.name = 'HttpError';
  }
}

export const notFound = (what: string): HttpError => new HttpError(404, `${what} not found`);
export const forbidden = (why = 'forbidden'): HttpError => new HttpError(403, why);
export const unauthorized = (why = 'sign in required'): HttpError => new HttpError(401, why);
export const badRequest = (why: string, details?: Record<string, unknown>): HttpError => new HttpError(400, why, details);
export const conflict = (why: string): HttpError => new HttpError(409, why);


/** What a rendered bundle, or an HTML file opened in place (VAN-3113), may do: show its own styles and packed pictures, run nothing, and reach nothing. */
export const BUNDLE_POLICY = "default-src 'none'; style-src 'unsafe-inline'; img-src data:; sandbox";

/**
 * What an HTML slide's page may do, shown live in a reader's browser
 * (VAN-3033): its own styles, pictures, and faces, which it carries, and
 * the slide font set from the hub's public font files; nothing else, and
 * no script. In its sandbox it holds no origin, so it carries no cookie
 * of the reader's to the one place it may load from.
 */
export const SLIDE_PAGE_POLICY = "default-src 'none'; style-src 'unsafe-inline' data:; img-src data:; font-src data: 'self'; sandbox";

/** Who may draw a frame of the hub's: its own pages, and those of the members Sprout's panel stands beside (VAN-5030). A browser asks this of every page above the frame, so what the panel draws names them too. */
export const framedBy = (members: readonly string[]): string => `frame-ancestors ${["'self'", ...members].join(' ')}`;
