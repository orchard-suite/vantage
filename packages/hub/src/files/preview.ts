/** Which links are a person's file store's own (VAN-5028 point 10). Pure. */

/** Whether a link is served by one of `origins`, read as a content security policy reads them: `*.` is every host under it. */
export function servedBy(origins: readonly string[], link: string): boolean {
  const u = URL.parse(link);
  return u !== null && origins.some((o) => (o.startsWith('https://*.') ? u.protocol === 'https:' && u.host.endsWith(o.slice('https://*'.length).toLowerCase()) : u.origin === o.toLowerCase()));
}
