"use client";
import { useRouter } from "next/navigation";
import { useId, useRef, useState } from "react";
import { toast } from "sonner";
import { restoreBackupAction, restoreUploadAction } from "@/actions/backups";
import { Button } from "@/components/ui/button";
import type { BackupEntry } from "@/lib/db/backup";

const when = (iso: string) =>
  new Date(iso).toLocaleString("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });

const size = (bytes: number) =>
  bytes < 1024 * 1024
    ? `${Math.round(bytes / 1024)} KB`
    : `${(bytes / 1024 / 1024).toFixed(1)} MB`;

export function RestoreBackups({ backups }: { backups: BackupEntry[] }) {
  const router = useRouter();
  const uid = useId();
  const fileRef = useRef<HTMLInputElement>(null);
  const [confirming, setConfirming] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [showAll, setShowAll] = useState(false);
  const shown = showAll ? backups : backups.slice(0, 5);

  function done(r: Awaited<ReturnType<typeof restoreBackupAction>>) {
    if (!r.ok) {
      toast.error(r.error);
      return;
    }
    toast.success(
      `Restored. What was there before is saved as ${r.safetyBackup}.`,
    );
    setConfirming(null);
    router.refresh();
  }

  async function restore(name: string) {
    setBusy(true);
    try {
      done(await restoreBackupAction(name));
    } finally {
      setBusy(false);
    }
  }

  async function upload(file: File) {
    if (
      !window.confirm(
        `Replace everything in this book with ${file.name}? The current data is backed up first.`,
      )
    )
      return;
    const form = new FormData();
    form.set("file", file);
    setBusy(true);
    try {
      done(await restoreUploadAction(form));
    } finally {
      setBusy(false);
      if (fileRef.current) fileRef.current.value = "";
    }
  }

  return (
    <div>
      <h3 className="mb-1 text-body font-semibold">Restore</h3>
      <p className="mb-3 text-caption text-ink-2">
        Puts this book back the way it was in a backup. The app backs up what is
        there now first, so a restore can be undone the same way.
      </p>
      {backups.length === 0 ? (
        <p className="mb-3 text-caption text-ink-3">
          No backups yet. One is made before every import and restore.
        </p>
      ) : (
        <table className="mb-3 w-full text-caption">
          <thead>
            <tr className="border-b border-line text-left text-ink-2">
              <th className="py-1.5 pr-2 font-medium">Backup from</th>
              <th className="py-1.5 pr-2 text-right font-medium">
                Transactions
              </th>
              <th className="py-1.5 pr-2 font-medium">Latest</th>
              <th className="py-1.5 pr-2 text-right font-medium">Size</th>
              <th className="py-1.5" />
            </tr>
          </thead>
          <tbody>
            {shown.map((b) => (
              <tr key={b.name} className="border-b border-line last:border-0">
                <td className="py-1.5 pr-2">{when(b.modified)}</td>
                <td className="tnum py-1.5 pr-2 text-right">
                  {b.info?.transactions ?? "?"}
                </td>
                <td className="tnum py-1.5 pr-2 text-ink-2">
                  {b.info?.lastTransaction ?? "—"}
                </td>
                <td className="tnum py-1.5 pr-2 text-right text-ink-2">
                  {size(b.bytes)}
                </td>
                <td className="py-1.5 text-right whitespace-nowrap">
                  {confirming === b.name ? (
                    <>
                      <Button
                        size="sm"
                        variant="destructive"
                        disabled={busy}
                        onClick={() => restore(b.name)}
                      >
                        {busy ? "Restoring…" : "Yes, restore"}
                      </Button>
                      <Button
                        size="sm"
                        variant="ghost"
                        disabled={busy}
                        onClick={() => setConfirming(null)}
                      >
                        Cancel
                      </Button>
                    </>
                  ) : (
                    <Button
                      size="sm"
                      variant="outline"
                      disabled={busy || !b.info}
                      onClick={() => setConfirming(b.name)}
                    >
                      Restore…
                    </Button>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      {backups.length > 5 && (
        <Button
          size="sm"
          variant="ghost"
          className="mb-3"
          onClick={() => setShowAll(!showAll)}
        >
          {showAll ? "Show fewer" : `Show all ${backups.length}`}
        </Button>
      )}
      <div className="flex items-center gap-3">
        <label htmlFor={`${uid}-file`} className="text-caption text-ink-2">
          Or restore a downloaded backup file:
        </label>
        <input
          id={`${uid}-file`}
          ref={fileRef}
          type="file"
          accept=".db,application/octet-stream"
          disabled={busy}
          className="text-caption"
          onChange={(e) => {
            const f = e.target.files?.[0];
            if (f) void upload(f);
          }}
        />
      </div>
    </div>
  );
}
