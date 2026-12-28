// One run at a time for each project. The lock holds the number of the process that made it, in the format
// Quick Fix reads. A leftover lock must never block for good: a number can belong to a newer program by now.
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fail } from "./project.js";

const drop = (file) => fs.rmSync(file, { force: true });
const statId = (file) => {
  const st = fs.lstatSync(file, { throwIfNoEntry: false, bigint: true });
  return st ? `${st.dev}:${st.ino}` : null;
};
const dropIfSame = (file, expectedId) => {
  if (expectedId && statId(file) === expectedId) drop(file);
};
const ageOf = (file) => { const st = fs.statSync(file, { throwIfNoEntry: false }); return st ? Date.now() - st.mtimeMs : 0; };

/** When a process started, in milliseconds, or null when the system does not say. */
function startedAt(pid) {
  if (pid === process.pid) return Date.now() - process.uptime() * 1000;
  try {
    if (process.platform === "linux") {
      const ticks = Number(fs.readFileSync(`/proc/${pid}/stat`, "utf8").replace(/^.*\)/s, "").trim().split(/\s+/)[19]);
      const boot = Number(/^btime (\d+)$/m.exec(fs.readFileSync("/proc/stat", "utf8"))[1]);
      return (boot + ticks / 100) * 1000 || null;
    }
    const windows = process.platform === "win32";
    const [program, args] = windows
      ? [path.join(process.env.SystemRoot || "C:\\Windows", "System32", "WindowsPowerShell", "v1.0", "powershell.exe"),
        ["-NoLogo", "-NoProfile", "-NonInteractive", "-Command", `(Get-CimInstance Win32_Process -Filter 'ProcessId=${pid}').CreationDate.ToUniversalTime().ToString('yyyy-MM-ddTHH:mm:ss.fffZ')`]]
      : ["/bin/ps", ["-o", "lstart=", "-p", String(pid)]];
    const r = spawnSync(program, args, { cwd: path.dirname(process.execPath), env: { ...process.env, LC_ALL: "C" }, encoding: "utf8", timeout: 10_000, windowsHide: true });
    return Date.parse(r.stdout.trim()) || null;
  } catch { return null; }
}

/** Returns { stale, id } where `id` pins the exact lock inode inspected so unlink never deletes a newer lock. */
function inspectStale(lock) {
  const st = fs.lstatSync(lock, { bigint: true });
  const id = `${st.dev}:${st.ino}`;
  const mtimeMs = Number(st.mtimeNs / 1_000_000n);
  const pid = Number(fs.readFileSync(lock, "ascii"));
  // The number is written right after the file is made, so an old lock without one was left by a crash.
  if (!Number.isSafeInteger(pid) || pid < 1) return { stale: Date.now() - mtimeMs > 10_000, id };
  try { process.kill(pid, 0); } catch (error) { if (error.code === "ESRCH") return { stale: true, id }; }
  // A wide margin: the two times can come from clocks that differ, and a live lock must never be taken.
  const started = startedAt(pid);
  return { stale: started !== null && started > mtimeMs + 30_000, id };
}

const busy = (file) => fail(`Another fix is running in this project. Retry after it finishes. If no Caelo is running on this computer, delete this file and retry: ${file}`);

function acquire(lock) {
  const create = () => {
    const fd = fs.openSync(lock, "wx", 0o600);
    try {
      fs.writeSync(fd, String(process.pid));
      const st = fs.fstatSync(fd, { bigint: true });
      return `${st.dev}:${st.ino}`;
    } finally { fs.closeSync(fd); }
  };
  try { return create(); } catch (error) { if (error.code !== "EEXIST") throw error; }
  const guard = lock + ".recover"; // only one process at a time may judge and replace a lock
  const staleGuardId = ageOf(guard) > 60_000 ? statId(guard) : null;
  if (staleGuardId) dropIfSame(guard, staleGuardId);
  let guardId;
  try {
    const gfd = fs.openSync(guard, "wx", 0o600);
    try { const gst = fs.fstatSync(gfd, { bigint: true }); guardId = `${gst.dev}:${gst.ino}`; }
    finally { fs.closeSync(gfd); }
  } catch (error) { if (error.code === "EEXIST") busy(guard); throw error; }
  try {
    if (fs.existsSync(lock)) {
      const { stale, id } = inspectStale(lock);
      if (!stale) busy(lock);
      // Verify the lock inode did not change while inspecting PID/creation time before unlinking.
      if (statId(lock) !== id) busy(lock);
      dropIfSame(lock, id);
    }
    return create();
  } catch (error) {
    if (error.code === "EEXIST" || error.code === "ENOENT") busy(lock);
    throw error;
  } finally { dropIfSame(guard, guardId); }
}

export function withLock(lock, run) {
  const myId = acquire(lock);
  try { return run(); } finally { dropIfSame(lock, myId); }
}
