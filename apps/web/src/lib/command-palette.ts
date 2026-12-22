/** Pure filtering/ranking for the Ctrl/Cmd+K command palette (17.07/17.08). */
export interface PaletteCommand {
  href: string;
  label: string;
  keywords: string;
}
export function filterCommands(commands: PaletteCommand[], query: string): PaletteCommand[] {
  const q = query.trim().toLowerCase();
  if (!q) return commands;
  return commands
    .map((command) => {
      const label = command.label.toLowerCase();
      const haystack = `${label} ${command.keywords.toLowerCase()}`;
      const score = label.startsWith(q) ? 0 : label.includes(q) ? 1 : haystack.includes(q) ? 2 : -1;
      return { command, score };
    })
    .filter((entry) => entry.score >= 0)
    .sort((a, b) => a.score - b.score)
    .map((entry) => entry.command);
}
export function nextPaletteIndex(current: number, delta: number, length: number): number {
  if (length <= 0) return 0;
  return (current + delta + length) % length;
}
export function isPaletteShortcut(event: {
  key: string;
  ctrlKey: boolean;
  metaKey: boolean;
  altKey: boolean;
}): boolean {
  return (event.ctrlKey || event.metaKey) && !event.altKey && event.key.toLowerCase() === 'k';
}

/** Window event the topbar ⌘K chip dispatches to open the palette. */
export const OPEN_COMMAND_PALETTE_EVENT = 'careerscope:open-command-palette';
