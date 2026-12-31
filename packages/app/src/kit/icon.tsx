/** The hub's 16px line icons: 1.5px round strokes on a 16 grid, in the current color. */
import { BEE, PATHS } from '../../../hub/src/web/icons.ts';

export type IconName = keyof typeof PATHS;

export function isIcon(name: string): name is IconName {
  return name in PATHS;
}

export function Icon({ name, size = 16, className }: { readonly name: IconName; readonly size?: number; readonly className?: string }) {
  if (name === 'bee')
    return (
      <svg width={size} height={size} viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth={BEE.width} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" {...(className ? { className } : {})}>
        <path d={BEE.wings} fill="currentColor" fillOpacity={0.18} />
        <path d={BEE.body} />
        {size > BEE.small ? <path className="bee-stripe" d={BEE.stripe} /> : null}
        <path d={BEE.eye} strokeWidth={BEE.eyeWidth} />
      </svg>
    );
  const w = name === 'more' || name === 'grip' ? 2.4 : 1.5;
  return (
    <svg width={size} height={size} viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth={w} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" {...(className ? { className } : {})}>
      <path d={PATHS[name]} />
    </svg>
  );
}
