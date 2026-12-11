/** An item's page, by the slug of the workspace that holds it and its key. Pure, so the app and the hub share it. */
export const itemHref = (slug: string, key: string): string => `/w/${encodeURIComponent(slug)}/work/${encodeURIComponent(key)}`;
