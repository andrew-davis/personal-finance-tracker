import fs from "node:fs";
import path from "node:path";
import type { RequestState } from "./budget";

/**
 * SimpleFIN's daily request limit belongs to the connection, not to a
 * database. When two books sync through one connection, they point
 * `FINANCE_SIMPLEFIN_COUNTER` at the same small JSON file and count there
 * together. Unset, each database keeps its own count in `settings`.
 */
export function sharedCounterFile(
  env: Record<string, string | undefined> = process.env,
): string | null {
  const f = env.FINANCE_SIMPLEFIN_COUNTER?.trim();
  return f ? f : null;
}

/** The stored state, or null when the file is missing or unreadable. */
export function readSharedCounter(file: string): RequestState | null {
  let raw: string;
  try {
    raw = fs.readFileSync(file, "utf8");
  } catch {
    return null;
  }
  try {
    const v = JSON.parse(raw) as Partial<RequestState> | null;
    if (!v || typeof v.day !== "string" || typeof v.count !== "number")
      return null;
    return { day: v.day, count: v.count };
  } catch {
    return null;
  }
}

/** Write through a temp file so a reader never sees half a file. */
export function writeSharedCounter(file: string, state: RequestState): void {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = `${file}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(state));
  fs.renameSync(tmp, file);
}
