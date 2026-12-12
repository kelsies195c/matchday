// Program-text helpers shared by the server and the browser.

/** Control lines in the screen stream. They start with `#`, a comment in openui-lang, so a parser ignores them. */
export const CONTROL = "#matchday:";

/** The program text out of a model reply: the fenced block if there is one, else the whole text. */
export function extractProgram(raw: string): string {
  const cleaned = raw
    .split("\n")
    .filter((l) => !l.startsWith(CONTROL))
    .join("\n");
  const fence = cleaned.match(/```[a-z-]*[ \t]*\n?([\s\S]*?)(```|$)/);
  return (fence && /=/.test(fence[1]) ? fence[1] : cleaned).trim();
}

/**
 * Only the statements that are finished: up to the last newline outside brackets and strings. The screen
 * renders these as a finished program while the rest streams, so each Query runs as soon as its line is whole.
 */
export function completeStatements(text: string): string {
  let depth = 0;
  let quote: string | null = null;
  let cut = -1;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quote) {
      if (c === "\\") i++;
      else if (c === quote) quote = null;
    } else if (c === '"' || c === "'") quote = c;
    else if (c === "(" || c === "[" || c === "{") depth++;
    else if (c === ")" || c === "]" || c === "}") depth = Math.max(0, depth - 1);
    else if (c === "\n" && depth === 0) cut = i;
  }
  return cut === -1 ? "" : text.slice(0, cut);
}

/** The headline of a program, for pins and history. */
export function screenTitle(program: string): string | null {
  return program.match(/^\s*root\s*=\s*Screen\(\s*"([^"]{1,80})"/m)?.[1] ?? null;
}
