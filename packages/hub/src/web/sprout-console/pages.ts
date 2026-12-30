/** Every page of the Sprout section by its address, for the app and for an agent's text alike. */
import { notFound } from '../../http.ts';
import { SPROUT_PAGES, type SproutPage } from '../sprout-paths.ts';
import { adoptionPage } from './adoption.ts';
import { agentsPage } from './agents.ts';
import { answersPage } from './answers.ts';
import { appsPage } from './apps.ts';
import type { ConsolePage } from './blocks.ts';
import { costPage } from './cost.ts';
import { failuresPage, problemPage } from './failures.ts';
import { helpPage, personHelp } from './help.ts';
import { homePage } from './home.ts';
import { limitsPage } from './limits.ts';
import { modelsPage } from './models.ts';
import type { At, Page } from './page-kit.ts';
import { peoplePage } from './people.ts';
import { runningPage } from './running.ts';
import { safetyPage } from './safety.ts';
import { servicePage } from './service.ts';
import { versionsPage } from './versions.ts';
import { orgCardPage, voicePage } from './voice.ts';

const PAGE: Readonly<Record<SproutPage, Page>> = {
  adoption: adoptionPage,
  answers: answersPage,
  failures: failuresPage,
  service: servicePage,
  cost: costPage,
  people: peoplePage,
  voice: voicePage,
  apps: appsPage,
  agents: agentsPage,
  models: modelsPage,
  limits: limitsPage,
  safety: safetyPage,
  versions: versionsPage,
  help: helpPage,
};

export interface FoundPage {
  readonly page: ConsolePage;
  /** The page of the nav it is, or is under; none is the section's first. */
  readonly on?: SproutPage;
  /** It is one thing under that page: a problem, a card, a person. */
  readonly under: boolean;
  /** What the way back calls it, where its title is its page's own. */
  readonly crumb?: string;
}

/** The page at a path under the section: '', 'adoption', 'failures/<id>', 'service/running', 'voice/card/<id>', 'help/<id>'. */
export async function consolePage(a: At, path: string): Promise<FoundPage> {
  if (!path) return { page: await homePage(a), under: false };
  const [first = '', ...rest] = path.split('/');
  const on = SPROUT_PAGES.find((x) => x === first);
  if (!on) throw notFound('that page of Sprout');
  const id = rest.at(-1) ?? '';
  if (!rest.length) return { page: await PAGE[on](a), on, under: false };
  if (on === 'failures' && rest.length === 1) return { page: await problemPage(a, id), on, under: true };
  if (on === 'service' && rest.length === 1 && id === 'running') return { page: await runningPage(a), on, under: true };
  if (on === 'help' && rest.length === 1) return { ...(await personHelp(a, id)), on, under: true };
  if (on === 'voice' && rest.length === 2 && rest[0] === 'card') return { page: await orgCardPage(a, id), on, under: true };
  throw notFound('that page of Sprout');
}
