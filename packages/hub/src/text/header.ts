/**
 * The fields between the --- lines of a record or an item. A title is
 * prose: the rest of its line is the title, so a colon or a # in it is
 * kept as written, never read as YAML.
 */
import { parse as parseYaml } from 'yaml';

/** A plain value YAML would misread: one with `: ` or ` #` in it, not already quoted or a block. */
const PROSE = /^(title):[ \t]+(?!["'|>[{&*!])(.*?)[ \t]*$/;

/** Parses a header, reading each prose field's line as its text. */
export function parseHeader(yaml: string): unknown {
  return parseYaml(
    yaml
      .split('\n')
      .map((line) => {
        const m = PROSE.exec(line);
        return m && /: |\s#/.test(m[2]!) ? `${m[1]}: ${JSON.stringify(m[2])}` : line;
      })
      .join('\n'),
  );
}
