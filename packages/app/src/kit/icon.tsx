/** The hub's 16px line icons: 1.5px round strokes on a 16 grid, in the current color. */
import { PATHS } from '../../../hub/src/web/icons.ts';

export type IconName = keyof typeof PATHS;

export function isIcon(name: string): name is IconName {
  return name in PATHS;
}

export function Icon({ name, size = 16, className }: { readonly name: IconName; readonly size?: number; readonly className?: string }) {
  const w = name === 'more' || name === 'grip' ? 2.4 : 1.5;
  return (
    <svg width={size} height={size} viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth={w} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" {...(className ? { className } : {})}>
      <path d={PATHS[name]} />
    </svg>
  );
}
