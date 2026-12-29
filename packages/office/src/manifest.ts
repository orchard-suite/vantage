/**
 * The Office add-in that puts Sprout in a pane inside Word and PowerPoint
 * (VAN-5030 point 4, VAN-5028 point 6). Its page is the hub's own
 * (`/office/pane`), so the manifest is written for one hub: its address,
 * and an id made from that address, so two hubs never share an add-in. The
 * hub serves it at `/office/manifest.xml`, for a person to add to their
 * Office and for an admin to deploy to a whole organization.
 */
import { createHash } from 'node:crypto';
import { button, ICON, LABELS } from './buttons.ts';

/** Where the hub serves the pane, the dialog that signs a person in to it, and this manifest. */
export const PANE_PATH = '/office/pane';
export const SIGN_IN_PATH = '/office/signed-in';
export const MANIFEST_PATH = '/office/manifest.xml';

/** A GUID made from the hub's address and what it names, the same every time for one hub. */
export function hubGuid(what: string, publicUrl: string): string {
  const h = createHash('sha256').update(`${what}:${new URL(publicUrl).origin}`).digest('hex');
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-5${h.slice(13, 16)}-${((parseInt(h.slice(16, 18), 16) & 0x3f) | 0x80).toString(16)}${h.slice(18, 20)}-${h.slice(20, 32)}`;
}

/** The add-in's id: the same every time for one hub. */
export const addinId = (publicUrl: string): string => hubGuid('vantage-office-addin', publicUrl);

/** Text made safe inside XML. */
export const xml = (s: string): string => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

/** The Vantage group on one app's Home tab, with the button that opens Sprout. */
const home = (host: 'Document' | 'Presentation'): string => `
      <Host xsi:type="${host}">
        <DesktopFormFactor>
          <ExtensionPoint xsi:type="PrimaryCommandSurface">
            <OfficeTab id="TabHome">
              <Group id="vantage.${host}.group">
                <Label resid="vantage.label"/>
                  ${ICON}${button(`sprout.${host}.open`, 'sprout.label', 'sprout.tip', `<Action xsi:type="ShowTaskpane">
                    <TaskpaneId>vantage.sprout</TaskpaneId>
                    <SourceLocation resid="sprout.pane"/>
                  </Action>`)}
              </Group>
            </OfficeTab>
          </ExtensionPoint>
        </DesktopFormFactor>
      </Host>`;

/** The manifest for one hub. */
export function officeManifest(publicUrl: string, version: string): string {
  const origin = new URL(publicUrl).origin;
  const at = (path: string): string => xml(`${origin}${path}`);
  // Office takes a four-part version.
  const four = `${version.split('-')[0]?.split('.').concat(['0', '0', '0', '0']).slice(0, 4).join('.')}`;
  return `<?xml version="1.0" encoding="UTF-8"?>
<OfficeApp xmlns="http://schemas.microsoft.com/office/appforoffice/1.1" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance" xmlns:bt="http://schemas.microsoft.com/office/officeappbasictypes/1.0" xsi:type="TaskPaneApp">
  <Id>${addinId(publicUrl)}</Id>
  <Version>${four}</Version>
  <ProviderName>Vantage</ProviderName>
  <DefaultLocale>en-US</DefaultLocale>
  <DisplayName DefaultValue="${LABELS.group}"/>
  <Description DefaultValue="Ask Sprout about the file you have open, beside it."/>
  <IconUrl DefaultValue="${at('/icon-192.png')}"/>
  <HighResolutionIconUrl DefaultValue="${at('/icon-512.png')}"/>
  <SupportUrl DefaultValue="${at('/')}"/>
  <AppDomains>
    <AppDomain>${xml(origin)}</AppDomain>
  </AppDomains>
  <Hosts>
    <Host Name="Document"/>
    <Host Name="Presentation"/>
  </Hosts>
  <Requirements>
    <Sets DefaultMinVersion="1.1">
      <Set Name="DialogApi" MinVersion="1.1"/>
    </Sets>
  </Requirements>
  <DefaultSettings>
    <SourceLocation DefaultValue="${at(PANE_PATH)}"/>
  </DefaultSettings>
  <Permissions>ReadWriteDocument</Permissions>
  <VersionOverrides xmlns="http://schemas.microsoft.com/office/taskpaneappversionoverrides" xsi:type="VersionOverridesV1_0">
    <Hosts>${home('Document')}${home('Presentation')}
    </Hosts>
    <Resources>
      <bt:Images>
        <bt:Image id="vantage.icon" DefaultValue="${at('/icon-192.png')}"/>
      </bt:Images>
      <bt:Urls>
        <bt:Url id="sprout.pane" DefaultValue="${at(PANE_PATH)}"/>
      </bt:Urls>
      <bt:ShortStrings>
        <bt:String id="vantage.label" DefaultValue="${LABELS.group}"/>
        <bt:String id="sprout.label" DefaultValue="${LABELS.sprout}"/>
      </bt:ShortStrings>
      <bt:LongStrings>
        <bt:String id="sprout.tip" DefaultValue="Ask Sprout about the file you have open, beside it."/>
      </bt:LongStrings>
    </Resources>
  </VersionOverrides>
</OfficeApp>
`;
}
