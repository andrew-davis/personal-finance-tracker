import { listAccounts } from "@/actions/accounts";
import { getHouseholdAction } from "@/actions/household";
import { getPaydayAction, getSettingsPage } from "@/actions/settings";
import { getConnectionAction } from "@/actions/simplefin";
import { PaydayForm } from "@/components/finance/budget/PaydayForm";
import { CategoryManager } from "@/components/finance/CategoryManager";
import { HouseholdCard } from "@/components/finance/household/HouseholdCard";
import { RerunButton } from "@/components/finance/RerunButton";
import { RestoreBackups } from "@/components/finance/RestoreBackups";
import { ConnectionsCard } from "@/components/finance/simplefin/ConnectionsCard";
import { buttonVariants } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { currentBook } from "@/lib/book";
import { listBackups } from "@/lib/db/backup";
import { dbPath } from "@/lib/db/client";
import { relativeSince } from "@/lib/simplefin/relative";

export const dynamic = "force-dynamic";

const stampDate = (iso: string) =>
  new Date(iso).toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
  });

export default async function SettingsPage() {
  const { tree } = await getSettingsPage();
  const { stored, resolved } = await getPaydayAction();
  const connection = await getConnectionAction();
  const household = await getHouseholdAction();
  const appAccounts = (await listAccounts()).map((a) => ({
    id: a.id,
    name: a.name,
  }));
  const now = new Date();
  return (
    <>
      <h1 className="mb-6 text-title font-semibold">Settings</h1>
      <div className="grid gap-6">
        <HouseholdCard
          tokenSet={household.tokenSet}
          createdAtLabel={
            household.createdAt ? stampDate(household.createdAt) : null
          }
          origin={household.origin}
        />
        <ConnectionsCard
          connection={connection}
          appAccounts={appAccounts}
          connectedLabel={
            connection.connectedAt ? stampDate(connection.connectedAt) : null
          }
          lastSyncLabel={
            connection.lastSyncAt
              ? relativeSince(connection.lastSyncAt, now)
              : null
          }
        />
        <Card>
          <h2 className="mb-1 text-headline font-semibold">Payday</h2>
          <p className="mb-4 text-caption text-ink-2">
            Used for safe to spend on Home.
          </p>
          <PaydayForm
            key={JSON.stringify(stored ?? resolved?.config ?? null)}
            stored={stored}
            resolved={resolved}
          />
        </Card>
        <Card>
          <h2 className="mb-2 text-headline font-semibold">Data</h2>
          <p className="mb-4 text-caption text-ink-2">
            Re-applies merchant cleanup, transfer detection, rules and refund
            matching to every transaction. Your manual categories are kept.
          </p>
          <RerunButton />
          <hr className="my-4 border-border" />
          <p className="mb-4 text-caption text-ink-2">
            Copies the database with everything in it. Keep it somewhere safe.
          </p>
          <a
            href="/api/export/backup"
            download
            className={buttonVariants({ variant: "outline", size: "sm" })}
          >
            Download a backup
          </a>
          <hr className="my-4 border-border" />
          <RestoreBackups
            backups={listBackups(dbPath()).filter(
              // Business backups made before they had their own name are
              // also called finance-…; keep them out of the personal list.
              (b) => !b.info || b.info.book === currentBook(),
            )}
          />
        </Card>
        <div>
          <h2 className="mb-4 text-headline font-semibold">Categories</h2>
          <CategoryManager tree={tree} />
        </div>
      </div>
    </>
  );
}
