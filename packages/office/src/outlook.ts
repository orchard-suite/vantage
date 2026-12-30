/**
 * The Outlook add-in that puts Sprout beside a mail (VAN-5030 point 4, the
 * second door). Its entry is Vantage, with two buttons under it. Sprout
 * opens the same pane as Word and PowerPoint, signed in through the same
 * dialog. Send to Chief of Staff opens the hub's front door for the email
 * in the person's browser (VAN-5076), and signs in to nothing itself. Like
 * the others it is written for one hub, with an id of its own.
 *
 * It is written twice, as Office asks. An Outlook that can say which email
 * is selected in the list takes the inner one, whose buttons work with the
 * Reading Pane hidden and with nothing selected. Outlook offers that only
 * to a button that opens a panel, so Send is one there. An older Outlook
 * takes the outer one, whose buttons wait for an open email.
 */
import { button, LABELS } from './buttons.ts';
import { hubGuid, PANE_PATH, xml } from './manifest.ts';
import { COMMANDS_PATH, SELECTED_SET, SEND_FUNCTION, SEND_PATH } from './send.ts';

export const OUTLOOK_MANIFEST_PATH = '/office/outlook.xml';

/** The add-in's id: the same every time for one hub, and never the Word and PowerPoint add-in's. */
export const outlookId = (publicUrl: string): string => hubGuid('vantage-outlook-addin', publicUrl);

type Surface = 'MessageReadCommandSurface' | 'MessageComposeCommandSurface';

/** A panel's page. Only a button on a message read may open with no email open. */
const panel = (page: string, unopened: boolean): string => `<Action xsi:type="ShowTaskpane">
                    <SourceLocation resid="${page}"/>${unopened ? '\n                    <SupportsNoItemContext>true</SupportsNoItemContext>' : ''}
                  </Action>`;
const call = `<Action xsi:type="ExecuteFunction">
                    <FunctionName>${SEND_FUNCTION}</FunctionName>
                  </Action>`;

/** The buttons on a surface Outlook names, in one group, which Outlook shows as one button: Sprout on a message read or being written, and Send on one read. */
function surface(name: Surface, fromList: boolean): string {
  const read = name === 'MessageReadCommandSurface';
  const id = read ? 'read' : 'compose';
  const sprout = button(`sprout.${id}.open`, 'sprout.label', 'sprout.tip', panel('sprout.pane', read && fromList));
  const send = read ? button('vantage.read.send', 'send.label', 'send.tip', fromList ? panel('vantage.send', true) : call) : '';
  return `
          <ExtensionPoint xsi:type="${name}">
            <OfficeTab id="TabDefault">
              <Group id="sprout.${id}.group">
                <Label resid="vantage.label"/>${sprout}${send}
              </Group>
            </OfficeTab>
          </ExtensionPoint>`;
}

/** What one version of Outlook's buttons holds: the calls it needs, the buttons, and the pages and words they name. */
function buttons(at: (path: string) => string, set: string, fromList: boolean): string {
  return `
    <Requirements>
      <bt:Sets DefaultMinVersion="${set}">
        <bt:Set Name="Mailbox"/>
      </bt:Sets>
    </Requirements>
    <Hosts>
      <Host xsi:type="MailHost">
        <DesktopFormFactor>
          <FunctionFile resid="vantage.commands"/>${surface('MessageReadCommandSurface', fromList)}${surface('MessageComposeCommandSurface', fromList)}
        </DesktopFormFactor>
      </Host>
    </Hosts>
    <Resources>
      <bt:Images>
        <bt:Image id="vantage.icon" DefaultValue="${at('/icon-192.png')}"/>
      </bt:Images>
      <bt:Urls>
        <bt:Url id="sprout.pane" DefaultValue="${at(PANE_PATH)}"/>
        <bt:Url id="vantage.commands" DefaultValue="${at(COMMANDS_PATH)}"/>${fromList ? `\n        <bt:Url id="vantage.send" DefaultValue="${at(SEND_PATH)}"/>` : ''}
      </bt:Urls>
      <bt:ShortStrings>
        <bt:String id="vantage.label" DefaultValue="${LABELS.group}"/>
        <bt:String id="sprout.label" DefaultValue="${LABELS.sprout}"/>
        <bt:String id="send.label" DefaultValue="${LABELS.send}"/>
      </bt:ShortStrings>
      <bt:LongStrings>
        <bt:String id="sprout.tip" DefaultValue="Ask Sprout about your mail and your team's work."/>
        <bt:String id="send.tip" DefaultValue="Opens Vantage, which asks whether to send this email to your chief of staff."/>
      </bt:LongStrings>
    </Resources>`;
}

/** The manifest for one hub. It asks for the whole mailbox because Outlook tells an add-in which email is selected in the list only with that; the add-in reads the email's id, subject, and sender, and writes nothing. */
export function outlookManifest(publicUrl: string, version: string): string {
  const origin = new URL(publicUrl).origin;
  const at = (path: string): string => xml(`${origin}${path}`);
  // Office takes a four-part version.
  const four = (version.split('-')[0] ?? '').split('.').concat(['0', '0', '0', '0']).slice(0, 4).join('.');
  return `<?xml version="1.0" encoding="UTF-8"?>
<OfficeApp xmlns="http://schemas.microsoft.com/office/appforoffice/1.1" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance" xmlns:bt="http://schemas.microsoft.com/office/officeappbasictypes/1.0" xsi:type="MailApp">
  <Id>${outlookId(publicUrl)}</Id>
  <Version>${four}</Version>
  <ProviderName>Vantage</ProviderName>
  <DefaultLocale>en-US</DefaultLocale>
  <DisplayName DefaultValue="${LABELS.group}"/>
  <Description DefaultValue="Send a mail to your chief of staff in Vantage, or ask Sprout beside it, with the same conversations and tools as in your hub."/>
  <IconUrl DefaultValue="${at('/icon-192.png')}"/>
  <HighResolutionIconUrl DefaultValue="${at('/icon-512.png')}"/>
  <SupportUrl DefaultValue="${at('/')}"/>
  <AppDomains>
    <AppDomain>${xml(origin)}</AppDomain>
  </AppDomains>
  <Hosts>
    <Host Name="Mailbox"/>
  </Hosts>
  <Requirements>
    <Sets>
      <Set Name="Mailbox" MinVersion="1.5"/>
    </Sets>
  </Requirements>
  <FormSettings>
    <Form xsi:type="ItemRead">
      <DesktopSettings>
        <SourceLocation DefaultValue="${at(PANE_PATH)}"/>
        <RequestedHeight>250</RequestedHeight>
      </DesktopSettings>
    </Form>
  </FormSettings>
  <Permissions>ReadWriteMailbox</Permissions>
  <Rule xsi:type="RuleCollection" Mode="Or">
    <Rule xsi:type="ItemIs" ItemType="Message" FormType="Read"/>
    <Rule xsi:type="ItemIs" ItemType="Message" FormType="Edit"/>
  </Rule>
  <DisableEntityHighlighting>false</DisableEntityHighlighting>
  <VersionOverrides xmlns="http://schemas.microsoft.com/office/mailappversionoverrides" xsi:type="VersionOverridesV1_0">${buttons(at, '1.5', false)}
    <VersionOverrides xmlns="http://schemas.microsoft.com/office/mailappversionoverrides/1.1" xsi:type="VersionOverridesV1_1">${buttons(at, SELECTED_SET, true)}
    </VersionOverrides>
  </VersionOverrides>
</OfficeApp>
`;
}
