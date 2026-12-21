"use server";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { getDb } from "@/lib/db/client";
import { ASSET_CLASSES } from "@/lib/investments/classes";
import { setHoldingClass } from "@/lib/investments/load";

export async function setHoldingClassAction(
  key: string,
  assetClass: string | null,
): Promise<{ ok: true } | { ok: false; error: string }> {
  const p = z
    .object({
      key: z.string().min(1).max(200),
      assetClass: z.enum(ASSET_CLASSES).nullable(),
    })
    .safeParse({ key, assetClass });
  if (!p.success) return { ok: false, error: "Pick an asset class." };
  setHoldingClass(getDb(), p.data.key, p.data.assetClass);
  revalidatePath("/investments");
  return { ok: true };
}
