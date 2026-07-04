"use server";

import { and, eq } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { db } from "@/db";
import { episodes, series, shots } from "@/db/schema";
import { enqueue } from "@/lib/pipeline/queue";
import { requireSession } from "@/lib/session";

/** The single entry point: one prompt in, a serialized show out. */
export async function createSeries(formData: FormData) {
  const session = await requireSession();
  const premise = String(formData.get("premise") ?? "").trim();
  const episodeCount = Math.min(6, Math.max(2, Number(formData.get("episodeCount") ?? 3)));
  if (premise.length < 12) {
    throw new Error("Give your premise at least a sentence.");
  }
  const [row] = await db
    .insert(series)
    .values({
      userId: session.user.id,
      title: premise.slice(0, 40),
      premise,
      episodeCount,
    })
    .returning();
  await enqueue("plan_series", { seriesId: row.id });
  redirect(`/studio/series/${row.id}`);
}

async function ownedSeries(seriesId: string) {
  const session = await requireSession();
  const [s] = await db
    .select()
    .from(series)
    .where(and(eq(series.id, seriesId), eq(series.userId, session.user.id)));
  if (!s) throw new Error("Series not found");
  return s;
}

export async function generateEpisode(seriesId: string, episodeId: string) {
  const s = await ownedSeries(seriesId);
  const [ep] = await db
    .select()
    .from(episodes)
    .where(and(eq(episodes.id, episodeId), eq(episodes.seriesId, s.id)));
  if (!ep) throw new Error("Episode not found");
  if (!["planned", "failed"].includes(ep.status)) return;

  // A failed episode that already has a shot list resumes where it stopped:
  // re-shoot only the shots that never got an approved take.
  const existing = await db.select().from(shots).where(eq(shots.episodeId, ep.id));
  if (existing.length > 0) {
    const unfinished = existing
      .filter((sh) => sh.status !== "approved")
      .sort((a, b) => a.index - b.index);
    await db
      .update(episodes)
      .set({ status: "generating", error: null })
      .where(eq(episodes.id, ep.id));
    for (const sh of unfinished) {
      await db.update(shots).set({ status: "pending" }).where(eq(shots.id, sh.id));
    }
    // Only kick off the first unfinished shot — the verify step chains the
    // rest so each shot can use its predecessor's last frame.
    if (unfinished.length) {
      await enqueue("generate_shot", { shotId: unfinished[0].id });
    }
  } else {
    await db.update(episodes).set({ status: "scripting", error: null }).where(eq(episodes.id, ep.id));
    await enqueue("script_episode", { episodeId: ep.id });
  }
  revalidatePath(`/studio/series/${seriesId}`);
}

export async function retrySeries(seriesId: string) {
  const s = await ownedSeries(seriesId);
  if (s.status !== "failed") return;
  await db.update(series).set({ status: "drafting", error: null }).where(eq(series.id, s.id));
  await enqueue("plan_series", { seriesId: s.id });
  revalidatePath(`/studio/series/${seriesId}`);
}

export async function deleteSeries(seriesId: string) {
  const s = await ownedSeries(seriesId);
  await db.delete(series).where(eq(series.id, s.id));
  redirect("/studio");
}
