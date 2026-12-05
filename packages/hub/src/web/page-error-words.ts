/** What a reader meets when a page cannot be shown, by status: pure, so the app says the same words in its frame. */

/** The sign-in page, coming back to `back` (a path and its query) afterwards. */
export function signInUrl(back: string): string {
  return back === '/' ? '/signin' : `/signin?return=${encodeURIComponent(back)}`;
}

const MESSAGES: Record<number, { readonly title: string; readonly text: string }> = {
  401: { title: 'Sign in to continue', text: 'You are not signed in. Sign in, then open the link again.' },
  403: { title: 'No access', text: 'You are signed in, but you do not have access to this. Ask the owner of the space to add you.' },
  404: { title: 'Not found', text: 'Nothing is at this address that you can open. Ask the person who shared the link where it is now.' },
  410: { title: 'Deleted', text: 'This was deleted. Ask the person who shared the link where its content went.' },
  429: { title: 'Too many requests', text: 'Vantage is getting a lot of requests from you. Wait a minute, then try again.' },
  503: { title: 'Busy', text: 'Vantage is busy drawing. Try again in a few seconds.' },
};
const FAULT = { title: 'Something went wrong', text: 'Vantage could not open this page. Try again in a moment.' };

/** A status's title and words, as a reader meets them. */
export function errorWords(status: number): { readonly title: string; readonly text: string } {
  return MESSAGES[status] ?? FAULT;
}
