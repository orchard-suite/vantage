/**
 * The things a change made, read back from the lines `changeText` answers
 * (VAN-0005): one line per thing, `created` or `saved`, its address, the
 * version it saved when it has one, a record's title, and its page on the
 * hub. Sprout's conversation reads them to show a card for each thing it
 * made, never its text (VAN-5042 point 11). A write that went through the
 * hub's API answers the same results as JSON, and reads the same. The words are `changeText`'s,
 * and its test holds this reader to them.
 */

export interface MadeThing {
  /** `created` for a new record; a document says `saved` whether it was new or not. */
  readonly verb: 'created' | 'saved';
  /** `workspace/document`, or a record's key. */
  readonly address: string;
  /** The version the change saved, for a document. */
  readonly version?: string;
  /** A record's title, as its line names it. */
  readonly title?: string;
  /** The thing's page on the hub. */
  readonly link: string;
}

const LINE = /^(created|saved) ([^\s:]+)(?:: (.*?)| version ([^\s.]+).*?| .*?)? (https?:\/\/\S+)$/;

/** What a change did to one thing, as its line needs it. */
interface Changed {
  readonly status: string;
  readonly message: string;
  readonly link?: string;
}

/** One change's line: what it said, with the thing's page at the end of the first line. */
export function changeLine(r: Changed): string {
  const [head = '', ...rest] = r.message.split('\n');
  return r.link && !r.message.includes(r.link) ? [`${head} ${r.link}`, ...rest].join('\n') : r.message;
}

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const listAt = (v: unknown, key: string): Record<string, unknown>[] => (isObject(v) && Array.isArray(v[key]) ? v[key].filter(isObject) : []);

/** The lines in one answer of the hub's API or its MCP door, as JSON: the `results` a write answers, or the text a tool answered. */
function linesIn(answer: unknown): string[] {
  const changed = listAt(answer, 'results').flatMap((r) =>
    (r['status'] === 'saved' || r['status'] === 'created') && typeof r['message'] === 'string' ? [changeLine({ status: r['status'], message: r['message'], ...(typeof r['link'] === 'string' ? { link: r['link'] } : {}) })] : [],
  );
  const said = isObject(answer) ? listAt(answer['result'], 'content').flatMap((c) => (typeof c['text'] === 'string' ? [c['text']] : [])) : [];
  return [...changed, ...said];
}

/** The text of a hub write's answer, whatever carried it: its lines as they are, and those inside a line of JSON, as a plain HTTP call or an event stream hands it on. */
function linesOf(text: string): string[] {
  return text.split('\n').flatMap((line) => {
    const json = line.trim().replace(/^data: ?/, '');
    if (!json.startsWith('{')) return [line];
    try {
      return linesIn(JSON.parse(json)).flatMap((t) => t.split('\n'));
    } catch {
      return [];
    }
  });
}

/** Every thing a change's answer says it made or saved, in order; a refusal, a conflict, or an unchanged thing is none. */
export function madeThings(text: string): MadeThing[] {
  const out: MadeThing[] = [];
  for (const line of linesOf(text)) {
    const m = LINE.exec(line.trim());
    if (!m) continue;
    const [, verb, address, named, version, link] = m;
    const title = named?.trim() || undefined;
    out.push({ verb: verb as MadeThing['verb'], address: address!, link: link!, ...(version ? { version } : {}), ...(title ? { title } : {}) });
  }
  return out;
}
