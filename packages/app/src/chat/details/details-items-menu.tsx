// upstream: t3code thread.details@7d506d4d63e9dedb4fa6feee44b38ed2ed41436b
/** The menu that shows and hides the card's items, from T3's details items menu, with a reset to the defaults. */
import { MenuCheckboxItem, MenuGroup, MenuGroupLabel, MenuItem, MenuSeparator } from '../ui/menu.tsx';
import { isDefaultThreadDetailsOrder, isDefaultThreadDetailsVisibility, resolveThreadDetailsOrder, resolveThreadDetailsVisibility, setThreadDetailsItem, THREAD_DETAILS_ITEMS } from './details-items.ts';
import { getThreadDetailsSettings, updateThreadDetailsSettings, useThreadDetailsSettings } from './details-settings.ts';

export function ThreadDetailsItemsMenuItems() {
  const visibility = useThreadDetailsSettings(resolveThreadDetailsVisibility);
  const order = useThreadDetailsSettings(resolveThreadDetailsOrder);
  return (
    <>
      <MenuGroup>
        <MenuGroupLabel>Show in conversation details</MenuGroupLabel>
        {THREAD_DETAILS_ITEMS.map((item) => (
          <MenuCheckboxItem key={item.id} checked={visibility[item.id]} onCheckedChange={(checked) => updateThreadDetailsSettings({ items: setThreadDetailsItem(getThreadDetailsSettings(), item, checked) })}>
            {item.label}
          </MenuCheckboxItem>
        ))}
      </MenuGroup>
      <MenuSeparator />
      <MenuItem disabled={isDefaultThreadDetailsVisibility(visibility) && isDefaultThreadDetailsOrder(order)} onClick={() => updateThreadDetailsSettings({ items: {}, order: [] })}>
        Reset to default
      </MenuItem>
    </>
  );
}
