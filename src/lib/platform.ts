// Platform detection for shortcut labels and small UI differences.
// macOS shows ⌘ ⌥ ⇧ glyphs; Windows and Linux spell out Ctrl, Alt and Shift.

function detectMac(): boolean {
  if (typeof navigator === 'undefined') return false;
  const nav = navigator as Navigator & { userAgentData?: { platform?: string } };
  const p = nav.userAgentData?.platform || nav.platform || nav.userAgent || '';
  return /mac|iphone|ipad/i.test(p);
}

export const isMac = detectMac();

/** Convert a mac-style shortcut label (⌘⇧R, ⌘⌥←, ⌘↩) for the given platform. */
export function kbdFor(mac: boolean, label: string): string {
  if (mac) return label;
  const mods: Record<string, string> = { '⌘': 'Ctrl', '⌥': 'Alt', '⇧': 'Shift', '⌃': 'Ctrl' };
  const keys: Record<string, string> = { '↩': 'Enter', '←': 'Left', '→': 'Right' };
  // Split runs like "⌘⇧R" into ["Ctrl", "Shift", "R"] and join with "+".
  return label.replace(/[⌘⌥⇧⌃]+[^\s⌘⌥⇧⌃]?/g, run => {
    const parts = [...run].map(ch => mods[ch] ?? keys[ch] ?? ch);
    return parts.join('+');
  });
}

/** Shortcut label for this platform. */
export const kbd = (label: string) => kbdFor(isMac, label);
