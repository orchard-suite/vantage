/** The way from any Sprout chat to the pages that shape it (VAN-5096). */
import { YOUR_SPROUT } from '../../../hub/src/web/settings-model.ts';

export const TuneButton = () => (
  <a className="btn sm" href={YOUR_SPROUT.href} title="Shape how Sprout works for you">
    Tune
  </a>
);
