/**
 * What a person reads for a tool (VAN-5096): its name, one plain sentence
 * on what it does for them, and the app whose logo it wears. The estate's
 * shed says it, beside who holds the tool. The hub says it for the tools
 * it opens itself, and for the rest its name and its app come from its id,
 * with no sentence made up. Pure.
 */
import { appOfServer } from '../sprout/apps.ts';
import { HUB_APP, WEB_APP } from '../sprout/watch/act-name.ts';
import type { Holdings } from './holdings.ts';

export interface ToolFace {
  readonly name: string;
  /** None where nobody wrote one. */
  readonly about?: string;
  readonly app: string;
}

const OWN: Readonly<Record<string, Omit<ToolFace, 'name'>>> = {
  [HUB_APP]: { app: 'vantage', about: 'Reads and writes your pages, decisions, and work here.' },
  [WEB_APP]: { app: 'web', about: 'Reads public web pages.' },
};

/** Each tool's face by its id; `title` is how the hub names one the shed says nothing of. */
export const faces =
  (holds: Pick<Holdings, 'words'> | undefined, title: (id: string) => string): ((id: string) => ToolFace) =>
  (id) => {
    const said = holds?.words.get(id);
    const own = OWN[id];
    const about = said?.about || own?.about;
    return { name: said?.title || title(id), app: said?.app || own?.app || appOfServer(id)?.app || id, ...(about ? { about } : {}) };
  };
