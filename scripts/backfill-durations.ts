/**
 * One-off: set shots.durationSec to the actual duration of each approved
 * clip so Remotion assembly doesn't truncate longer-than-scripted takes.
 *   npx tsx scripts/backfill-durations.ts <episodeId>
 */
import "dotenv/config";
import { and, desc, eq } from "drizzle-orm";
import { db } from "@/db";
import { clips, shots } from "@/db/schema";
import { probeDurationSec } from "@/lib/remotion/render";

async function main() {
  const epId = process.argv[2];
  if (!epId) throw new Error("usage: tsx scripts/backfill-durations.ts <episodeId>");

  const rows = await db.select().from(shots).where(eq(shots.episodeId, epId));
  for (const sh of rows) {
    const takes = await db
      .select()
      .from(clips)
      .where(and(eq(clips.shotId, sh.id), eq(clips.status, "passed")))
      .orderBy(desc(clips.verifierScore));
    const best = takes.find((t) => t.localPath);
    if (!best?.localPath) continue;
    const actual = await probeDurationSec(best.localPath);
    console.log(`shot ${sh.index}: scripted ${sh.durationSec}s -> actual ${actual.toFixed(2)}s`);
    await db.update(shots).set({ durationSec: actual }).where(eq(shots.id, sh.id));
  }
  process.exit(0);
}

main();
