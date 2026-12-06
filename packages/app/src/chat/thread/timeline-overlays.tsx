// upstream: t3code thread.view@1b9a7d73b98e4e95506904e3d893aac87656d148
/** What lies over the conversation: the button back to its end. */
import { Button } from '../ui/button.tsx';
import { ChevronDownIcon } from '../ui/icons.tsx';

/** Sits `bottom` pixels up, clear of the message box. */
export function ScrollToEndButton(props: { readonly bottom: number; readonly onScrollToEnd: () => void }) {
  return (
    <div className="pointer-events-none absolute inset-x-0 z-30 flex justify-center py-1.5" style={{ bottom: props.bottom }}>
      <Button data-scroll-to-end="true" onPointerDown={(event) => event.preventDefault()} onClick={props.onScrollToEnd} className="pointer-events-auto" size="xs" variant="glass">
        <ChevronDownIcon className="size-3.5" />
        Scroll to end
      </Button>
    </div>
  );
}
