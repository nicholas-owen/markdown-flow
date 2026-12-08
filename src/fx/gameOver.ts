/** What the keyboard does on the game over screen: initials, then Space to play again. */
export const NAME_LENGTH = 3;

export interface Over {
  name: string;
  /** Whether the score made the table and is still waiting for initials. */
  entering: boolean;
}

export type Act = "save" | "restart" | null;

export function pressKey(over: Over, key: string): { over: Over; act: Act; used: boolean } {
  const same = (act: Act = null) => ({ over, act, used: true });
  if (key === " ") return same("restart");
  if (key === "Enter") return over.entering ? { over: { ...over, entering: false }, act: "save", used: true } : same();
  if (key === "Backspace") return { over: over.entering ? { ...over, name: over.name.slice(0, -1) } : over, act: null, used: true };
  if (/^[a-z]$/i.test(key)) {
    const room = over.entering && over.name.length < NAME_LENGTH;
    return { over: room ? { ...over, name: over.name + key.toUpperCase() } : over, act: null, used: true };
  }
  // Anything else, Escape included, is left to leave play mode.
  return { over, act: null, used: false };
}
