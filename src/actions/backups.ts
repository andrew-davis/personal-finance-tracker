"use server";
import fs from "node:fs";
import path from "node:path";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { currentBook } from "@/lib/book";
import {
  backupPath,
  defaultBackupsDir,
  inspectBackup,
  restoreDb,
} from "@/lib/db/backup";
import { closeDb, dbPath } from "@/lib/db/client";

type Fail = { ok: false; error: string };
type Restored = { ok: true; safetyBackup: string };

function wrongBook(found: "personal" | "business"): Fail | null {
  const book = currentBook();
  if (found === book) return null;
  return {
    ok: false,
    error: `That is a ${found} backup and this is the ${book} book. Switch books first.`,
  };
}

function restoreFrom(source: string): Restored | Fail {
  const checked = inspectBackup(source);
  if (!checked.ok) return checked;
  const mismatch = wrongBook(checked.info.book);
  if (mismatch) return mismatch;
  const r = restoreDb(dbPath(), source, { close: closeDb });
  if (!r.ok) return r;
  revalidatePath("/", "layout");
  return { ok: true, safetyBackup: path.basename(r.safetyBackup) };
}

export async function restoreBackupAction(
  name: string,
): Promise<Restored | Fail> {
  if (!z.string().min(1).max(100).safeParse(name).success)
    return { ok: false, error: "Pick a backup." };
  const source = backupPath(dbPath(), name);
  if (!source) return { ok: false, error: "That backup no longer exists." };
  return restoreFrom(source);
}

/** Restores a backup file the user picked (one downloaded from Settings). */
export async function restoreUploadAction(
  form: FormData,
): Promise<Restored | Fail> {
  const file = form.get("file");
  if (!(file instanceof File) || file.size === 0)
    return { ok: false, error: "Choose a backup file." };
  const dir = defaultBackupsDir(dbPath());
  fs.mkdirSync(dir, { recursive: true });
  // Not named like a backup, so it never shows in the list or gets pruned.
  const tmp = path.join(dir, `upload-${Date.now()}.tmp`);
  fs.writeFileSync(tmp, Buffer.from(await file.arrayBuffer()));
  try {
    return restoreFrom(tmp);
  } finally {
    fs.rmSync(tmp, { force: true });
  }
}
