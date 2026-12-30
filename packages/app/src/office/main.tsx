/**
 * The pane's entry (VAN-5030 point 4), for every door: the page loads
 * Office's script, and this waits for it, then draws the pane. In a plain browser tab, where Office never comes, it
 * draws the pane all the same, which says where to open it to sign in.
 */
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { officeDoor, type DoorHost } from './door-host.ts';
import { officeApi } from './office-host.ts';
import { Pane } from './pane.tsx';
import '../app.css';

const client = new QueryClient({ defaultOptions: { queries: { refetchOnWindowFocus: false } } });

const draw = (door: DoorHost | undefined): void =>
  createRoot(document.getElementById('root')!).render(
    <StrictMode>
      <QueryClientProvider client={client}>
        <Pane door={door} origin={location.origin} />
      </QueryClientProvider>
    </StrictMode>,
  );

const office = officeApi();
if (office) void office.onReady().then((r) => draw(officeDoor(office, r.host)));
else draw(undefined);
