/**
 * Work that came back after it shipped (VAN-3081): an item left a done
 * state for an open one in the last two weeks. Its fact is how many times,
 * so it is raised again only when the item comes back once more.
 */
import type { Detector } from '../detector.ts';

export const cameBack: Detector = {
  id: 'came-back',
  about: 'an item came back after it shipped',
  detect(f) {
    return f.cameBack.map((x) => ({
      subject: x.item,
      scope: x.scope,
      title: `${x.item} came back after it shipped${x.times > 1 ? `, ${x.times} times in two weeks` : ''}`,
      severity: x.times > 1 ? ('medium' as const) : ('low' as const),
      evidence: [{ line: `came back ${x.last}${x.agent ? `; its last claim was ${x.agent}'s` : ''}`, address: `${x.item}#history` }],
      facts: { item: x.item, times: x.times },
    }));
  },
};
