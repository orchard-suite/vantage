/**
 * Vantage's look as a T3 Code theme: every color role T3 Code paints, in
 * light and dark, named from the tokens, so the theme holds no color of its
 * own and moves when a token moves. Sprout's chat began as T3 Code's chat
 * (VAN-5026), so each role takes the token the same part of Sprout wears:
 * the conversation list on sunken, the open conversation raised, a selected
 * one in the soft accent, the reader's words on message.
 */
import { DARK, LIGHT, type Surfaces } from './tokens.ts';

/** The id T3 Code publishes the theme under. */
export const T3_THEME_ID = 'vantage';

export type T3Roles = Readonly<Record<string, string>>;

export interface T3Theme {
  readonly version: 1;
  readonly name: string;
  readonly appearance: 'light';
  readonly canvas: string;
  readonly accent: string;
  readonly colors: T3Roles;
  /** The other appearance: light is the theme's own colors. */
  readonly variants: { readonly dark: T3Roles };
}

function roles(s: Surfaces): T3Roles {
  return {
    canvas: s.panel,
    chrome: s.sunken,
    toolbar: s.panel,
    toolbarForeground: s.ink2,
    toolbarBorder: s.line,
    toolbarControl: s.raise,
    toolbarControlForeground: s.ink2,
    toolbarControlHover: s.hover,
    surface: s.raise,
    surfaceRaised: s.raise,
    surfaceOverlay: s.raise,
    text: s.ink,
    textMuted: s.muted,
    border: s.line,
    input: s.line2,
    focus: s.accent,
    accent: s.accent,
    accentForeground: s.onAccent,
    secondary: s.sunken,
    secondaryForeground: s.ink,
    muted: s.sunken,
    mutedForeground: s.muted,
    placeholder: s.faint,
    secondaryLabel: s.muted,
    iconMuted: s.muted,
    error: s.health.off,
    errorForeground: s.bad.ink,
    errorSurface: s.bad.bg,
    warning: s.health.risk,
    warningForeground: s.warn.ink,
    warningSurface: s.warn.bg,
    update: s.accent,
    updateForeground: s.accentInk,
    updateSurface: s.accentSoft,
    accentSurface: s.accentSoft,
    accentSurfaceForeground: s.accentInk,
    messageSurface: s.message,
    messageForeground: s.ink,
    messageAction: s.accent,
    messageActionForeground: s.onAccent,
    messageActionHover: s.accentHover,
    codeBackground: s.sunken,
    codeForeground: s.ink,
    searchMatchBackground: s.warn.bg,
    searchMatchForeground: s.warn.ink,
    searchMatchActiveBackground: s.warn.line,
    searchMatchActiveForeground: s.warn.ink,
    sidebar: s.sunken,
    sidebarForeground: s.ink,
    sidebarMutedForeground: s.muted,
    sidebarControlSurface: s.bg,
    sidebarRowHover: s.hover,
    sidebarRowActive: s.raise,
    sidebarRowSelected: s.accentSoft,
    sidebarBorder: s.line,
    terminalBackground: s.sunken,
    terminalForeground: s.ink,
    terminalCursor: s.accent,
    terminalSelection: s.line2,
    terminalScrollbar: s.line2,
    terminalScrollbarHover: s.faint,
  };
}

/** The theme file T3 Code reads from its themes folder, or `t3 theme set` publishes. */
export function t3Theme(): T3Theme {
  return { version: 1, name: 'Vantage', appearance: 'light', canvas: LIGHT.panel, accent: LIGHT.accent, colors: roles(LIGHT), variants: { dark: roles(DARK) } };
}
