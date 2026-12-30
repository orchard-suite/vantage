import { expect, test } from 'bun:test';
import { namedKeys } from './keys.ts';

const msg = (message: string) => namedKeys({ message });

test('a commit names an item by trailer, hash, bare key, title, body, branch, or Meets line, and nothing inside a longer word', () => {
  // a trailer, a hash key, and a bare key are plain mentions
  {
    expect(msg('feat(web): add the login page\n\nWork: SW-12, PLAN-3')).toEqual({ work: ['SW-12', 'PLAN-3'], closes: [], meets: [], features: [] });
    expect(msg('feat(web): add the login page for #SW-12')).toEqual({ work: ['SW-12'], closes: [], meets: [], features: [] });
    expect(msg('fix: crash on save in SW-12')).toEqual({ work: ['SW-12'], closes: [], meets: [], features: [] });
    expect(msg('feat: add the page [SW-12] (PLAN-3)')).toEqual({ work: ['SW-12', 'PLAN-3'], closes: [], meets: [], features: [] });
  }
  // a mention beside a closing word stays a mention
  {
    expect(msg('feat: a page for SW-11\n\nFixes SW-12')).toEqual({ work: ['SW-11', 'SW-12'], closes: ['SW-12'], meets: [], features: [] });
  }
  // a key inside a longer word, a version, and a lower case key in a message name nothing
  {
    expect(msg('feat: add xSW-12, SW-12x, and SW_12').work).toEqual([]);
    expect(msg('feat: bump SW-12-2').work).toEqual([]);
    expect(msg('feat: fixes sw-12').work).toEqual([]);
  }
  // a key-shaped word of any prefix is read; the hub keeps only prefixes of kinds it has
  {
    expect(msg('feat: hash with SHA-256 for UTF-8 text').work).toEqual(['SHA-256', 'UTF-8']);
  }
  // a pull request's title and body name items, and its branch in any case
  {
    const got = namedKeys({ message: 'Merge pull request #7 from acme/login', pulls: [{ title: 'Add the login page', body: 'Closes SW-12', branch: 'user-sw-13-login' }, { title: 'PLAN-3: plan', body: '', branch: 'feature/plan_4' }] });
    expect(got).toEqual({ work: ['SW-12', 'SW-13', 'PLAN-3'], closes: ['SW-12'], meets: [], features: [] });
  }
  // a Meets line names the Done when lines a commit meets, and its keys count as named (VAN-3128)
  {
    expect(msg('feat: a page\n\nWork: SW-12\nMeets: SW-12#2, SW-12#3')).toEqual({ work: ['SW-12'], closes: [], meets: ['SW-12#2', 'SW-12#3'], features: [] });
    expect(msg('feat: a page\n\nmeets: #PLAN-3#1 SW-9#4')).toEqual({ work: ['PLAN-3', 'SW-9'], closes: [], meets: ['PLAN-3#1', 'SW-9#4'], features: [] });
    expect(msg('feat: a page\n\nWork: SW-12\nMeets: none')).toEqual({ work: ['SW-12'], closes: [], meets: [], features: [] });
    expect(msg('feat: a page\n\nMeets: SW-12#0, SW-12, sw-12#2')).toEqual({ work: ['SW-12'], closes: [], meets: [], features: [] });
    expect(msg('feat: it meets: SW-12#2 in prose').meets).toEqual([]);
  }
  // a Feature line names what a commit changed, by id or by key, and prose that says feature names nothing (VAN-3201)
  {
    expect(msg('fix: a page\n\nFeature: items, github/acme/shop/checkout\nWork: SW-12').features).toEqual(['items', 'github/acme/shop/checkout']);
    expect(msg('chore: a page\n\nFeature: none').features).toEqual(['none']);
    expect(msg('fix: this feature: items is slow').features).toEqual([]);
  }
  // a Handoff line is the builder's word to whoever builds next, to the end of its paragraph; with no item named it is nobody's (VAN-3211)
  {
    expect(msg('feat: a cache\n\nFixes SW-12\nHandoff: The cache key is the price list id.\n  A miss falls through to the API.\nMeets: SW-12#1').handoff).toBe('The cache key is the price list id. A miss falls through to the API.');
    expect(msg('feat: a cache\n\nHandoff: Nothing names an item here.').handoff).toBeUndefined();
    // work it only tells the next builder about is not work the commit did
    expect(msg('feat: a cache\n\nHandoff: The builder of SW-13 reads this first.\nIt fixes SW-14 too.\nFixes SW-12')).toEqual({ work: ['SW-12'], closes: ['SW-12'], meets: [], features: [], handoff: 'The builder of SW-13 reads this first. It fixes SW-14 too.' });
  }
});

test('closing words of GitHub, GitLab, and Jira close an item, and Linear’s only mention it', () => {
  // GitHub's closing words close, in any case, with a colon or a list
  {
    for (const w of ['close', 'closes', 'closed', 'fix', 'fixes', 'fixed', 'resolve', 'resolves', 'resolved']) {
      expect(msg(`feat: a page\n\n${w} SW-12`).closes).toEqual(['SW-12']);
      expect(msg(`feat: a page\n\n${w.toUpperCase()}: #SW-12`).closes).toEqual(['SW-12']);
    }
    expect(msg('feat: a page\n\nFixes SW-12, SW-13 and #SW-14').closes).toEqual(['SW-12', 'SW-13', 'SW-14']);
  }
  // GitLab's closing words close too, with their -ing forms
  {
    for (const w of ['implement', 'implements', 'implemented', 'implementing', 'closing', 'fixing', 'resolving']) expect(msg(`feat: a page\n\n${w} SW-12`).closes).toEqual(['SW-12']);
  }
  // Jira's #done closes; Linear's Part of, Ref, and Related to only mention
  {
    expect(msg('feat: a page\n\nSW-12 #done')).toEqual({ work: ['SW-12'], closes: ['SW-12'], meets: [], features: [] });
    expect(msg('feat: a page\n\nSW-12 #resolve')).toEqual({ work: ['SW-12'], closes: ['SW-12'], meets: [], features: [] });
    expect(msg('feat: a page\n\nPart of SW-12\nRef SW-13\nRelated to SW-14')).toEqual({ work: ['SW-12', 'SW-13', 'SW-14'], closes: [], meets: [], features: [] });
  }
});

