/** `vantage film`: makes a guide's films, stills, and pictures from the walks beside it, in the running app (@vantage/film). */
import { readFileSync, statSync } from 'node:fs';
import { dirname } from 'node:path';
import { film, type Filmed } from '@vantage/film';

export const FILM_HELP = `  film <guide>    Make a guide's films and pictures: do each task its walks folder holds (<film>.walk.yaml) in the
                  running app, take each picture its lists name (<any>.pictures.yaml), do each practice they name
                  (<any>.practices.yaml), and keep films/<film>.mp4, its still, pictures/<name>.webp,
                  pictures/practices/<name>.json with its screens, and films/looks.json beside it. A walk that stops says at which step, and
                  keeps the film it had. --at <url> the app; --only a,b; --headers <json file> sent with every request, or
                  --state <file> a Playwright sign-in state, for an app its reader signs in to. Needs Chrome, ffmpeg, and node.`;

export function filmed(made: readonly Filmed[]): string {
  return made.map((f) => (f.broke ? `${f.name}  ${f.broke}` : `${f.name}  ${f.seconds ? `${f.seconds} s` : `${f.width} x ${f.height}`}, ${Math.round((f.bytes ?? 0) / 1000)} KB${f.same ? ', as before' : ''}`)).join('\n');
}

export async function filmCommand(guide: string | undefined, flag: (name: string) => string | undefined): Promise<number> {
  const at = flag('at');
  if (!guide || !at) throw new Error('film needs the guide and where the app runs: vantage film docs/guide --at http://localhost:4000');
  const headers = flag('headers');
  const state = flag('state');
  const only = flag('only');
  const made = await film({
    guide: statSync(guide).isDirectory() ? guide : dirname(guide),
    base: at,
    ...(only ? { only: only.split(',') } : {}),
    ...(headers ? { headers: JSON.parse(readFileSync(headers, 'utf8')) as Record<string, string> } : {}),
    ...(state ? { state } : {}),
  });
  console.log(filmed(made));
  return made.some((f) => f.broke) ? 1 : 0;
}
