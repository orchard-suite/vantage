/**
 * The one viewport every page sets. It fills the phone's width and never
 * zooms in on its own: Safari on a phone zooms a page when a field smaller
 * than 16px takes focus, and the fields here are smaller. A person can still
 * pinch to zoom, which Safari keeps for reading. It imports nothing, so a
 * page drawn in the browser shares it too.
 */
export const VIEWPORT = '<meta name="viewport" content="width=device-width,initial-scale=1,maximum-scale=1,viewport-fit=cover">';
