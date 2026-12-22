/**
 * The Outlook add-in that puts Sprout beside a mail (VAN-5030 point 4, the
 * third door). It opens the same pane as Word and PowerPoint, from a
 * button on a message being read or written, and signs in through the
 * same dialog. On a message being read, a second button sends it to
 * Vantage: it opens the hub's front door for the message in the person's
 * browser (VAN-5076), and signs in to nothing itself. Like the others it is
 * written for one hub, with an id of its own.
 */
import { hubGuid, PANE_PATH, xml } from './manifest.ts';
import { COMMANDS_PATH, SEND_FUNCTION } from './send.ts';

export const OUTLOOK_MANIFEST_PATH = '/office/outlook.xml';

/** The add-in's id: the same every time for one hub, and never the Word and PowerPoint add-in's. */
export const outlookId = (publicUrl: string): string => hubGuid('vantage-outlook-addin', publicUrl);

/** The button that sends the message being read to Vantage. */
const send = `
                <Control xsi:type="Button" id="vantage.read.send">
                  <Label resid="send.label"/>
                  <Supertip>
                    <Title resid="send.label"/>
                    <Description resid="send.tip"/>
                  </Supertip>
                  <Icon>
                    <bt:Image size="16" resid="sprout.icon"/>
                    <bt:Image size="32" resid="sprout.icon"/>
                    <bt:Image size="80" resid="sprout.icon"/>
                  </Icon>
                  <Action xsi:type="ExecuteFunction">
                    <FunctionName>${SEND_FUNCTION}</FunctionName>
                  </Action>
                </Control>`;

/** The buttons on a surface Outlook names, in one group named Vantage, which Outlook shows as one button: the pane's on a message read or one being written, and the send button on one read. */
function button(surface: 'MessageReadCommandSurface' | 'MessageComposeCommandSurface'): string {
  const id = surface === 'MessageReadCommandSurface' ? 'read' : 'compose';
  return `
          <ExtensionPoint xsi:type="${surface}">
            <OfficeTab id="TabDefault">
              <Group id="sprout.${id}.group">
                <Label resid="vantage.label"/>
                <Control xsi:type="Button" id="sprout.${id}.open">
                  <Label resid="sprout.label"/>
                  <Supertip>
                    <Title resid="sprout.label"/>
                    <Description resid="sprout.tip"/>
                  </Supertip>
                  <Icon>
                    <bt:Image size="16" resid="sprout.icon"/>
                    <bt:Image size="32" resid="sprout.icon"/>
                    <bt:Image size="80" resid="sprout.icon"/>
                  </Icon>
                  <Action xsi:type="ShowTaskpane">
                    <SourceLocation resid="sprout.pane"/>
                  </Action>
                </Control>${id === 'read' ? send : ''}
              </Group>
            </OfficeTab>
          </ExtensionPoint>`;
}

/** The manifest for one hub. */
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
  <DisplayName DefaultValue="Vantage"/>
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
  <Permissions>ReadItem</Permissions>
  <Rule xsi:type="RuleCollection" Mode="Or">
    <Rule xsi:type="ItemIs" ItemType="Message" FormType="Read"/>
    <Rule xsi:type="ItemIs" ItemType="Message" FormType="Edit"/>
  </Rule>
  <DisableEntityHighlighting>false</DisableEntityHighlighting>
  <VersionOverrides xmlns="http://schemas.microsoft.com/office/mailappversionoverrides" xsi:type="VersionOverridesV1_0">
    <Requirements>
      <bt:Sets DefaultMinVersion="1.5">
        <bt:Set Name="Mailbox"/>
      </bt:Sets>
    </Requirements>
    <Hosts>
      <Host xsi:type="MailHost">
        <DesktopFormFactor>
          <FunctionFile resid="vantage.commands"/>${button('MessageReadCommandSurface')}${button('MessageComposeCommandSurface')}
        </DesktopFormFactor>
      </Host>
    </Hosts>
    <Resources>
      <bt:Images>
        <bt:Image id="sprout.icon" DefaultValue="${at('/icon-192.png')}"/>
      </bt:Images>
      <bt:Urls>
        <bt:Url id="sprout.pane" DefaultValue="${at(PANE_PATH)}"/>
        <bt:Url id="vantage.commands" DefaultValue="${at(COMMANDS_PATH)}"/>
      </bt:Urls>
      <bt:ShortStrings>
        <bt:String id="vantage.label" DefaultValue="Vantage"/>
        <bt:String id="sprout.label" DefaultValue="Sprout"/>
        <bt:String id="send.label" DefaultValue="Send to Vantage"/>
      </bt:ShortStrings>
      <bt:LongStrings>
        <bt:String id="sprout.tip" DefaultValue="Ask Sprout beside this mail."/>
        <bt:String id="send.tip" DefaultValue="Opens Vantage with this mail in your chief of staff's draft, for you to send."/>
      </bt:LongStrings>
    </Resources>
  </VersionOverrides>
</OfficeApp>
`;
}
