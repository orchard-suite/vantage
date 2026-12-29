/** The entry of the panel behind Send to Chief of Staff in Outlook (send-page.tsx): it waits for Office, then draws it. */
import { createRoot } from 'react-dom/client';
import { PANE_PATH } from '../../../office/src/manifest.ts';
import { followMail } from './mail.ts';
import { officeApi, openedInBrowser } from './office-host.ts';
import { paneJustLeft } from './pane-left.ts';
import { SendPage } from './send-page.tsx';
import '../app.css';

// Read before Office answers, while the pane's leaving is fresh.
const back = paneJustLeft(localStorage);
const office = officeApi();
void office?.onReady().then(() => {
  const leave = (): void => {
    // Office tells a page which app holds it in the address, so the pane gets it too.
    if (back) location.replace(`${PANE_PATH}${location.search}${location.hash}`);
    else office.context.ui.closeContainer?.();
  };
  createRoot(document.getElementById('root')!).render(<SendPage door={{ follow: followMail(office), open: (href) => openedInBrowser(office, href), leave }} origin={location.origin} />);
});
