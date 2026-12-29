/**
 * What Vantage's buttons are called inside Microsoft's apps, and how a
 * manifest writes one. Every add-in reads the names here, so they never
 * differ by app: the entry a person finds in the app is Vantage, and each
 * button under it says what it opens or does.
 */
export const LABELS = { group: 'Vantage', sprout: 'Sprout', send: 'Send to Chief of Staff' } as const;

/** The icon at the sizes Office asks for, one picture for all. */
export const ICON = `<Icon>
                    <bt:Image size="16" resid="vantage.icon"/>
                    <bt:Image size="32" resid="vantage.icon"/>
                    <bt:Image size="80" resid="vantage.icon"/>
                  </Icon>`;

/** One button: its id, the strings that name and explain it, and its action. */
export const button = (id: string, label: string, tip: string, action: string): string => `
                <Control xsi:type="Button" id="${id}">
                  <Label resid="${label}"/>
                  <Supertip>
                    <Title resid="${label}"/>
                    <Description resid="${tip}"/>
                  </Supertip>
                  ${ICON}
                  ${action}
                </Control>`;
