/**
 * Work that came back after it shipped (VAN-3081): an item left a done
 * state for an open one in the last two weeks. Its fact is how many times,
 * so it is raised again only when the item comes back once more.
 */
import type { Detector } from '../detector.ts';

export const cameBack: Detector = {
  id: 'came-back',
  about: 'an item was reopened after it was done',
  detect(f) {
    return f.cameBack.map((x) => ({
      subject: x.item,
      scope: x.scope,
      title: `${x.item} was reopened after it was done${x.times > 1 ? `, ${x.times} times in two weeks` : ''}`,
      lead: 'It was marked done, then opened again. Work that comes back was often not really finished.',
      severity: x.times > 1 ? ('medium' as const) : ('low' as const),
      evidence: [{ line: `reopened on ${x.last}${x.agent ? `; ${x.agent} worked on it last` : ''}`, address: `${x.item}#history` }],
      facts: { item: x.item, times: x.times },
    }));
  },
};
