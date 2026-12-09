/**
 * The pane's entry (VAN-5030 point 4), for every door: the page loads the
 * script of the app it sits in, Teams' or Office's, and this waits for it,
 * then draws the pane. In a plain browser tab, where neither comes, it
 * draws the pane all the same, which says where to open it to sign in.
 */
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { officeDoor, teamsDoor, type DoorHost } from './door-host.ts';
import { officeApi } from './office-host.ts';
import { teamsApi } from './teams-host.ts';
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

const teams = teamsApi();
const office = officeApi();
// Teams frames the tab; a page no one frames is a plain tab, where Teams never answers.
if (teams && window.parent !== window) teams.app.initialize().then(() => draw(teamsDoor(teams)), () => draw(undefined));
else if (office && !teams) void office.onReady().then((r) => draw(officeDoor(office, r.host)));
else draw(undefined);
