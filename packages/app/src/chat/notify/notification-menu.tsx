// upstream: t3code thread.notifications@6242f8283bcbffb3e0535547093687cd05c75127
/**
 * The person's notification settings, from T3's settings page, in a menu
 * on the list: how Sprout tells them when another conversation finishes,
 * fails, or needs them, and whether a notice shows in the page. Choosing
 * system notifications asks the browser's leave first, and says why when it
 * cannot have it.
 */
import { useState } from 'react';
import { BellIcon } from '../ui/icons.tsx';
import { Button } from '../ui/button.tsx';
import { Menu, MenuCheckboxItem, MenuGroup, MenuGroupLabel, MenuPopup, MenuRadioGroup, MenuRadioItem, MenuRadioItemIndicator, MenuSeparator, MenuTrigger } from '../ui/menu.tsx';
import { SharedTooltipTrigger } from '../ui/shared-tooltip.tsx';
import { updateNotificationSettings, useNotificationSettings } from './settings.ts';
import { hasDesktopNotifications, hasNotificationSound, NOTIFICATION_MODE_LABELS, unlockNotificationAudio, type NotificationMode } from './sound.ts';

const isMode = (value: unknown): value is NotificationMode => typeof value === 'string' && value in NOTIFICATION_MODE_LABELS;

/** Asks for the browser's leave to show system notifications; answers why not, or null once it has it. */
export async function askNotificationLeave(): Promise<string | null> {
  if (typeof Notification === 'undefined' || !window.isSecureContext) return 'Notifications need a supported browser over HTTPS. Sound only is still available.';
  try {
    const permission = await Notification.requestPermission();
    return permission === 'granted' ? null : 'Allow notifications in your browser or system settings, then choose this option again. Sound only is still available.';
  } catch {
    return 'Notifications are unavailable in this browser. Sound only is still available.';
  }
}

export function NotificationMenu() {
  const settings = useNotificationSettings();
  const [why, setWhy] = useState<string | null>(null);
  const [asking, setAsking] = useState(false);

  const choose = async (value: unknown) => {
    if (!isMode(value)) return;
    setWhy(null);
    if (hasNotificationSound(value)) unlockNotificationAudio();
    if (hasDesktopNotifications(value)) {
      setAsking(true);
      const refused = await askNotificationLeave();
      setAsking(false);
      if (refused !== null) {
        setWhy(refused);
        return;
      }
    }
    updateNotificationSettings({ mode: value });
  };

  return (
    <Menu>
      <SharedTooltipTrigger render={<MenuTrigger render={<Button size="icon-sm" variant="ghost" aria-label="Notifications" className="sm:size-7.5" />} />} label="Notifications">
        <BellIcon className="size-4 text-ink2" />
      </SharedTooltipTrigger>
      <MenuPopup align="end" className="max-w-72">
        <MenuGroup>
          <MenuGroupLabel>When another conversation finishes, fails, or needs you</MenuGroupLabel>
          <MenuRadioGroup value={settings.mode} onValueChange={(value) => void choose(value)}>
            {Object.entries(NOTIFICATION_MODE_LABELS).map(([value, label]) => (
              <MenuRadioItem key={value} value={value} disabled={asking} closeOnClick={false}>
                <span className="flex items-center justify-between gap-3">
                  {label}
                  <MenuRadioItemIndicator />
                </span>
              </MenuRadioItem>
            ))}
          </MenuRadioGroup>
          {why === null ? null : <p className="px-2 py-1 text-bad-ink text-xs">{why}</p>}
        </MenuGroup>
        <MenuSeparator />
        <MenuCheckboxItem variant="switch" checked={settings.inApp} onCheckedChange={(checked) => updateNotificationSettings({ inApp: checked })} closeOnClick={false}>
          Show a notice in Sprout while it has focus
        </MenuCheckboxItem>
      </MenuPopup>
    </Menu>
  );
}
