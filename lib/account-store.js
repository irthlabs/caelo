// The sign-in token and the prompt setting, in the user's own config folder. Nothing here unlocks anything:
// the saved tier only decides whether an offer is worth showing. The server decides what an account can use.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { randomBytes } from "node:crypto";
import { isInside, privateDir, realBase } from "./private-dir.js";

const TOKEN = /^caelo_cli_[A-Za-z0-9_-]{43}$/;
const fail = (message) => { throw new Error(message); };

export function configDir() {
  // The XDG rules say a relative path must be ignored. It would also land inside the project.
  const absolute = (value) => (value && path.isAbsolute(value) ? value : null);
  const base = process.platform === "win32"
    ? absolute(process.env.LOCALAPPDATA) || path.join(os.homedir(), "AppData", "Local")
    : absolute(process.env.XDG_CONFIG_HOME) || path.join(os.homedir(), ".config");
  return path.join(realBase(base), "caelo", "account");
}

// The nearest repository around the working folder, or the folder itself. A home folder (or a parent of
// one) is not a project, even for people who keep their dotfiles in git.
function currentProject() {
  const cwd = fs.realpathSync.native(process.cwd());
  let root = cwd;
  for (let dir = cwd; ; dir = path.dirname(dir)) {
    if (fs.existsSync(path.join(dir, ".git"))) { root = dir; break; }
    if (dir === path.dirname(dir)) break;
  }
  let home = os.homedir();
  try { home = fs.realpathSync.native(home); } catch { /* A container may have no home folder. */ }
  return [root, cwd].find((dir) => !isInside(dir, home)) ?? null;
}

function read(name) {
  try {
    const file = path.join(configDir(), name);
    const st = fs.lstatSync(file);
    if (!st.isFile() || st.size > 8192) return null;
    if (process.platform !== "win32" && (st.uid !== process.getuid() || st.mode & 0o077)) return null;
    const value = JSON.parse(fs.readFileSync(file, "utf8"));
    return value && typeof value === "object" ? value : null;
  } catch { return null; }
}

/** Checks that the folder is usable and private. Called before sign-in starts, so a token is never left homeless. */
export function prepareStore() {
  const dir = configDir();
  privateDir(dir, currentProject(), "The Caelo sign-in folder", fail);
  return dir;
}

function write(name, value) {
  const dir = prepareStore();
  const temp = path.join(dir, name + "." + randomBytes(6).toString("hex") + ".tmp");
  try {
    fs.writeFileSync(temp, JSON.stringify(value), { flag: "wx", mode: 0o600 });
    fs.renameSync(temp, path.join(dir, name));
  } catch (error) {
    fs.rmSync(temp, { force: true });
    throw error;
  }
}

export function validSession(s) {
  return Boolean(s && typeof s.token === "string" && TOKEN.test(s.token) &&
    typeof s.username === "string" && /^[a-z0-9_-]{3,32}$/.test(s.username) &&
    Number.isSafeInteger(s.expiresAt) && s.expiresAt > Date.now() / 1000);
}

export function loadSession() {
  const file = path.join(configDir(), "session.json");
  if (!fs.existsSync(file)) return null;
  // On Windows, verify folder privacy before trusting a saved session token (matching saveSession).
  if (process.platform === "win32") {
    try { privateDir(configDir(), currentProject(), "The Caelo sign-in folder", fail); } catch { return null; }
  }
  const s = read("session.json");
  if (!validSession(s)) return null;
  return { token: s.token, username: s.username, expiresAt: s.expiresAt, offerGuard: s.offerGuard === true };
}
export const saveSession = (session) => write("session.json", session);
export const clearSession = () => fs.rmSync(path.join(configDir(), "session.json"), { force: true });
export const promptsOff = () => read("settings.json")?.prompts === false;
/** Turning offers on also ends the week of rest after a "not now". */
export const setPrompts = (on) => write("settings.json", { prompts: on });
const REST = 7 * 24 * 60 * 60;
/** True for a week after the person last said "not now" to signing in. A clock set back never extends it. */
export function resting(now = Date.now() / 1000) {
  const askedAt = read("settings.json")?.askedAt;
  return Number.isFinite(askedAt) && askedAt <= now && now - askedAt < REST;
}
export const rest = (now = Date.now() / 1000) => write("settings.json", { ...read("settings.json"), askedAt: Math.floor(now) });
