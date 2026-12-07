// upstream: t3code kit.controls@7c6d78336c9655ac43953bbe0d82c0fa165269a2
/**
 * A one-line field. The frame around it carries the border and the focus
 * halo, so a menu's filter can take the field with no frame (`unstyled`).
 */
import { Input as InputPrimitive } from '@base-ui/react/input';
import type { ComponentProps, ReactElement, RefAttributes } from 'react';
import { cn } from './cn.ts';

type InputProps = Omit<InputPrimitive.Props & RefAttributes<HTMLInputElement>, 'size'> & {
  size?: 'sm' | 'compact' | 'default' | 'lg' | number;
  font?: 'default' | 'mono';
  unstyled?: boolean;
  nativeInput?: boolean;
};

function Input({ className, size = 'default', font = 'default', unstyled = false, nativeInput = false, ...props }: InputProps) {
  const field = cn(
    'h-8.5 w-full min-w-0 rounded-[inherit] border-0 bg-transparent px-3 font-[inherit] text-[length:inherit] text-ink leading-8.5 outline-none placeholder:text-faint focus-visible:shadow-none! sm:h-7.5 sm:leading-7.5',
    size === 'compact' && 'h-7 px-2.5 text-s leading-7 sm:h-7 sm:leading-7',
    size === 'sm' && 'h-7.5 px-2.5 leading-7.5 sm:h-6.5 sm:leading-6.5',
    size === 'lg' && 'h-9.5 leading-9.5 sm:h-8.5 sm:leading-8.5',
    props.type === 'search' && '[&::-webkit-search-cancel-button]:appearance-none [&::-webkit-search-decoration]:appearance-none',
    props.type === 'number' && '[appearance:textfield] [&::-webkit-inner-spin-button]:appearance-none [&::-webkit-outer-spin-button]:appearance-none',
  );
  const width = typeof size === 'number' ? { size } : {};
  let input: ReactElement;
  if (nativeInput) {
    const { style, onValueChange: _onValueChange, ...native } = props;
    input = <input className={field} data-slot="input" {...width} {...(typeof style === 'function' || style === undefined ? {} : { style })} {...(native as ComponentProps<'input'>)} />;
  } else {
    input = <InputPrimitive className={field} data-slot="input" {...width} {...props} />;
  }
  return (
    <span
      className={
        cn(
          !unstyled && 'relative inline-flex w-full rounded-m border border-line bg-sunken font-sans text-m text-ink transition-[border-color,box-shadow,background-color] duration-(--d-1) ease-out hover:border-line2 has-focus-visible:border-accent has-focus-visible:bg-raise has-focus-visible:shadow-(--halo) has-aria-invalid:border-bad-line has-aria-invalid:has-focus-visible:shadow-(--halo-bad) has-disabled:opacity-40',
          !unstyled && size === 'compact' && 'rounded-s',
          font === 'mono' && 'font-mono tabular-nums',
          className,
        ) || undefined
      }
      data-size={size}
      data-slot="input-control"
    >
      {input}
    </span>
  );
}

export { Input, type InputProps };
