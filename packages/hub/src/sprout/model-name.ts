/** A model's name as a person reads it, from the id it runs as. The hub's list of models and the chat's lists read this one rule. */

/** The id Claude runs as: a family, a version, and maybe a date and a context window, as in claude-haiku-4-5-20251001[1m]. */
const CLAUDE_ID = /^claude-([a-z]+)-(\d+(?:-\d+)*?)(?:-\d{8})?(?:\[[^\]]*\])?$/;

/** A Claude model's family and version, such as Haiku 4.5; none for any other id. */
export function claudeName(id: string): string | undefined {
  const [, family, version] = CLAUDE_ID.exec(id) ?? [];
  return family && version ? `${family.charAt(0).toUpperCase()}${family.slice(1)} ${version.replaceAll('-', '.')}` : undefined;
}
