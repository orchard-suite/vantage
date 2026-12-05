/** Request headers for the New page's calls: JSON, and the session's CSRF token the app hands the mount. */
export function headers(csrf: string | undefined): Record<string, string> {
  return { 'content-type': 'application/json', ...(csrf ? { 'x-csrf-token': csrf } : {}) };
}
