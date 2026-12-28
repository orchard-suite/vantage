/**
 * The line that says a newer release of the hub is ready. It never reloads
 * the page: the reader finishes what they are doing and reloads when they
 * choose, or opens another page, which loads the newer release by itself.
 * It says so when the page no longer updates, so nothing old reads as new.
 * And the boundary that keeps the frame from going blank: an app that
 * failed to draw says so, with a reload, instead of an empty page.
 */
import { Component, type ReactNode } from 'react';
import { Alert } from '../kit/alert.tsx';
import { codeMissed, useNewRelease, useStopped } from '../lib/release.ts';
import { pageFailed } from '../lib/telemetry.ts';

export function ReleaseNotice() {
  const ready = useNewRelease();
  const stopped = useStopped();
  if (ready === undefined) return null;
  const words =
    ready === true
      ? 'Part of this page needs the newest release of Vantage. Reload when it suits you.'
      : stopped
        ? `This page stopped updating, because Vantage ${ready} changed it. What you sent is saved. Reload to see what is new.`
        : `A new release of Vantage (${ready}) is out. Reload when it suits you; the next page you open loads it too.`;
  return (
    <Alert
      tone={stopped ? 'warn' : 'info'}
      icon="refresh"
      label="A newer release"
      act={
        <button type="button" className="btn sm" onClick={() => location.reload()}>
          Reload
        </button>
      }
    >
      {words}
    </Alert>
  );
}

/** Catches what the page boundary cannot, such as the frame failing to draw, and offers a reload in place of a blank page. */
export class AppBoundary extends Component<{ readonly children: ReactNode }, { failed: boolean }> {
  override state = { failed: false };
  static getDerivedStateFromError(): { failed: boolean } {
    return { failed: true };
  }
  override componentDidCatch(error: Error): void {
    pageFailed(error, 'app');
  }
  override render(): ReactNode {
    if (!this.state.failed) return this.props.children;
    return (
      <div className="empty-state">
        <div>
          <div className="title">This page stopped</div>
          <p>Something in it failed to draw. Reload to open it again.</p>
        </div>
        <div className="empty-acts">
          <button type="button" className="btn primary" onClick={() => location.reload()}>
            Reload
          </button>
        </div>
      </div>
    );
  }
}

/** A part of the app's own code that failed to load (Vite's preload failing) means a reload is needed: the reader is told, never reloaded. */
export function hearMissingCode(): void {
  addEventListener('vite:preloadError', () => codeMissed());
}
