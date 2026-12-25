// How to write a command that this person can paste: npx puts no caelo command on the PATH.
import { clean } from "./rules.js";

export const CAELO = process.env.npm_command === "exec" ? "npx caelo" : "caelo";

/**
 * A folder as an argument after a command. A name no shell takes as plain text in quotes is left for the person to type:
 * PowerShell also ends a string at a curly quote, and in Bash a backslash hides the quote after it.
 */
export const folder = (target) => {
  let text = clean(String(target), 1000);
  const whole = text === String(target);
  if (process.platform === "win32" && text.startsWith("\\\\")) text = text.replaceAll("\\", "/"); // \\server\share
  return /^[\w./:-][\w./:~-]*$/.test(text) ? text : whole && !/["`$%!\r\n\u201c-\u201f]|\\$/.test(text) ? `"${text}"` : "<path>";
};
