/**
 * A guide's drawings, one for each part it can have: the square, the
 * diamond, and the ball of Vantage's own cover, doing what the part is
 * about. The pieces marked `up`, `up2`, and `mv` move a little when a
 * reader points at the card (look-guide-use.ts).
 */
import type { GuideArt as Art } from '../../../hub/src/web/guide-model.ts';

/** Each drawing's ground, and what stands on it. */
const ART: Record<Art, readonly [string, string]> = {
  start: [
    'var(--blueprint)',
    '<path d="M-300 150H620" stroke="var(--g-cream)" stroke-opacity=".35"/><path class="mv" d="M160 150C160 110 60 120 60 180M160 150C170 120 270 130 280 180" stroke="var(--g-cream)" stroke-opacity=".25" fill="none"/><rect x="96" y="88" width="62" height="62" rx="6" fill="var(--g-red)"/><circle class="up" cx="196" cy="119" r="31" fill="var(--accent)"/><rect class="up2" x="120" y="24" width="54" height="54" rx="6" fill="var(--g-amber)" transform="rotate(45 147 51)"/>',
  ],
  day: [
    'var(--g-amber)',
    '<circle class="up" cx="160" cy="118" r="66" fill="var(--g-cream)"/><rect x="-300" y="118" width="920" height="200" fill="var(--g-red)"/><g fill="var(--g-cream)"><rect x="28" y="132" width="70" height="8" rx="4"/><rect class="mv" x="112" y="132" width="110" height="8" rx="4" opacity=".7"/><rect x="58" y="150" width="120" height="8" rx="4" opacity=".7"/><rect class="mv" x="194" y="150" width="74" height="8" rx="4"/></g><circle cx="160" cy="118" r="5" fill="var(--blueprint)"/>',
  ],
  write: [
    'var(--g-teal)',
    '<rect x="86" y="34" width="96" height="124" rx="6" fill="var(--blueprint)" transform="rotate(-9 134 96)"/><rect class="up" x="122" y="28" width="96" height="128" rx="6" fill="var(--g-cream)"/><g fill="var(--blueprint)"><rect x="136" y="46" width="46" height="9" rx="3"/><rect x="136" y="66" width="68" height="4" rx="2" opacity=".4"/><rect x="136" y="77" width="60" height="4" rx="2" opacity=".4"/></g><rect x="136" y="96" width="30" height="30" rx="3" fill="var(--g-red)"/><circle cx="188" cy="111" r="15" fill="var(--accent)"/><circle class="mv" cx="236" cy="52" r="20" fill="var(--g-amber)"/>',
  ],
  track: [
    'var(--g-cream)',
    '<path d="M-300 92H280" stroke="var(--blueprint)" stroke-width="3"/><circle cx="52" cy="92" r="20" fill="var(--blueprint)"/><circle cx="124" cy="92" r="20" fill="var(--accent)"/><circle class="mv" cx="196" cy="92" r="20" fill="var(--g-amber)"/><rect class="up" x="246" y="66" width="52" height="52" rx="6" fill="var(--g-red)"/><path d="m259 92 9 9 17-18" stroke="var(--g-cream)" stroke-width="5" fill="none" stroke-linecap="round" stroke-linejoin="round"/>',
  ],
  plan: [
    'var(--accent)',
    '<g><rect x="36" y="124" width="86" height="24" rx="4" fill="var(--blueprint)"/><rect class="mv" x="92" y="92" width="92" height="24" rx="4" fill="var(--g-cream)"/><rect class="mv" x="150" y="60" width="80" height="24" rx="4" fill="var(--g-amber)"/><rect x="206" y="28" width="78" height="24" rx="4" fill="var(--g-red)"/></g><path d="M246 -60V260" stroke="var(--g-cream)" stroke-width="2" stroke-dasharray="4 5"/>',
  ],
  desk: [
    'var(--g-teal)',
    '<path d="M-300 132H620V320H-300Z" fill="var(--blueprint)"/><rect x="58" y="112" width="204" height="24" rx="5" fill="var(--g-cream)"/><path class="up" d="M124 112a36 36 0 0 1 72 0Z" fill="var(--g-amber)"/><circle class="up" cx="160" cy="70" r="7" fill="var(--g-red)"/><g class="mv"><rect x="26" y="34" width="66" height="44" rx="7" fill="var(--g-cream)"/><path d="m42 76 0 15 15-15Z" fill="var(--g-cream)"/><rect x="38" y="46" width="42" height="6" rx="3" fill="var(--g-red)"/><rect x="38" y="59" width="28" height="6" rx="3" fill="var(--blueprint)" opacity=".4"/></g><g class="up2"><rect x="230" y="22" width="66" height="44" rx="7" fill="var(--accent)"/><path d="m280 64 0 15-15-15Z" fill="var(--accent)"/><path d="m250 44 9 9 17-18" stroke="var(--g-cream)" stroke-width="5" fill="none" stroke-linecap="round" stroke-linejoin="round"/></g>',
  ],
  decide: [
    'var(--g-red)',
    '<path d="M160 280V112M160 112 66 40M160 112l94-72" stroke="var(--g-cream)" stroke-width="7" fill="none"/><rect class="up" x="126" y="78" width="68" height="68" rx="6" fill="var(--g-amber)" transform="rotate(45 160 112)"/><circle cx="66" cy="40" r="17" fill="var(--blueprint)"/><circle cx="254" cy="40" r="17" fill="var(--g-cream)"/>',
  ],
  agents: [
    'var(--g-pale)',
    '<path d="M160 170V84" stroke="var(--g-green)" stroke-width="7"/><path class="up" d="M160 98C160 58 128 36 84 36c0 42 30 62 76 62Z" fill="var(--g-green)"/><path class="up2" d="M160 82c0-34 26-52 66-52 0 38-26 52-66 52Z" fill="var(--g-mint)"/><rect x="40" y="128" width="32" height="32" rx="4" fill="var(--g-red)"/><circle class="mv" cx="256" cy="144" r="16" fill="var(--accent)"/><rect x="-300" y="160" width="920" height="90" fill="var(--blueprint)"/>',
  ],
  account: [
    'var(--g-violet)',
    '<path d="M78 280V196a82 82 0 0 1 164 0V280Z" fill="var(--blueprint)"/><circle class="up" cx="160" cy="72" r="36" fill="var(--g-amber)"/><rect class="mv" x="236" y="30" width="30" height="30" rx="4" fill="var(--g-cream)"/><circle cx="66" cy="60" r="14" fill="var(--g-red)"/>',
  ],
  admin: [
    'var(--blueprint)',
    '<g stroke="var(--g-cream)" stroke-opacity=".45" stroke-width="2" fill="none"><circle cx="160" cy="92" r="66"/><circle cx="160" cy="92" r="42"/><path d="M160 92 226 92M160 92 118 134M160 92 128 34"/></g><circle cx="160" cy="92" r="18" fill="var(--g-amber)"/><circle class="mv" cx="226" cy="92" r="11" fill="var(--accent)"/><rect class="mv" x="104" y="128" width="22" height="22" rx="3" fill="var(--g-red)"/><circle cx="128" cy="34" r="10" fill="var(--g-cream)"/>',
  ],
};

export function GuideArt({ art }: { readonly art: Art }) {
  const [ground, shapes] = ART[art];
  return (
    <svg className="gart" viewBox="0 0 320 180" preserveAspectRatio="xMidYMid slice" aria-hidden="true" style={{ background: ground }}>
      <g transform="translate(160 90) scale(.74) translate(-160 -90)" dangerouslySetInnerHTML={{ __html: shapes }} />
    </svg>
  );
}

/** The three shapes of the cover in a row, for the end of a practice. */
export function GuideShapes() {
  return (
    <svg className="k" viewBox="0 0 86 34" aria-hidden="true">
      <rect x="2" y="6" width="24" height="24" rx="4" fill="var(--g-red)" />
      <rect x="34" y="8" width="19" height="19" rx="3" fill="var(--g-amber)" transform="rotate(45 43.5 17.5)" />
      <circle cx="72" cy="18" r="12.5" fill="var(--accent)" />
    </svg>
  );
}
