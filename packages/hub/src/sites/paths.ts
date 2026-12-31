/** Where a site's icon is served. The app and the hub both write it. Pure. */
export const siteIconPath = (host: string): string => `/api/sites/${encodeURIComponent(host.toLowerCase())}/icon`;
