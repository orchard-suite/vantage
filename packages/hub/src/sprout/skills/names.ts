/**
 * The names Sprout calls a space's skills by (VAN-5042 point 16): a
 * conversation loads each space's as one plugin, `space-<slug>`, so a skill
 * is `space-<slug>:<name>`. The prefix keeps a space's own apart from a
 * plugin of the same name in its person's packs, which it could otherwise
 * stand in for. The estate's own skills are `estate:<name>`.
 */

/** The estate's own skills, written by its admins: the texts that may fill the chief of staff slot. */
export const ESTATE = 'estate';

const PREFIX = 'space-';

/** The plugin a conversation loads a space's skills as. */
export const spacePlugin = (slug: string): string => `${PREFIX}${slug}`;

/** The space a called plugin's skills are of, when it is a space's. */
export const spaceOfPlugin = (plugin: string): string | undefined => (plugin.startsWith(PREFIX) ? plugin.slice(PREFIX.length) : undefined);

/** A skill by the name Sprout, the settings, and the counts call it. */
export const calledName = (s: { readonly origin: 'estate' | 'workspace'; readonly namespace: string; readonly name: string }): string => `${s.origin === 'workspace' ? spacePlugin(s.namespace) : s.namespace}:${s.name}`;
