import "dotenv/config";
import { claimNextJob, completeJob, failJob } from "@/lib/pipeline/queue";
import { handlers } from "@/lib/pipeline/handlers";
import { logEvent } from "@/lib/pipeline/events";
import { db } from "@/db";
import { clips, episodes, series, shots } from "@/db/schema";
import { eq } from "drizzle-orm";
import { providerName } from "@/lib/env";

const CONCURRENCY = Number(process.env.WORKER_CONCURRENCY ?? 3);
const IDLE_POLL_MS = 1500;

let active = 0;
let stopping = false;

/** Terminal failure: surface it on the affected series/episode so the UI shows it. */
async function markFailed(jobType: string, payload: Record<string, string | number>, message: string) {
  try {
    const seriesId = typeof payload.seriesId === "string" ? payload.seriesId : null;
    let episodeId = typeof payload.episodeId === "string" ? payload.episodeId : null;
    // Shot- and clip-level jobs only carry their own id; walk up to the episode.
    if (!seriesId && !episodeId) {
      let shotId = typeof payload.shotId === "string" ? payload.shotId : null;
      if (!shotId && typeof payload.clipId === "string") {
        const [clip] = await db.select().from(clips).where(eq(clips.id, payload.clipId));
        shotId = clip?.shotId ?? null;
      }
      if (shotId) {
        const [shot] = await db.select().from(shots).where(eq(shots.id, shotId));
        if (shot) {
          await db.update(shots).set({ status: "failed" }).where(eq(shots.id, shot.id));
          episodeId = shot.episodeId;
        }
      }
    }
    if (seriesId) {
      await db.update(series).set({ status: "failed", error: message }).where(eq(series.id, seriesId));
      await logEvent({ seriesId, stage: jobType, level: "error", message });
    }
    if (episodeId) {
      const [ep] = await db.select().from(episodes).where(eq(episodes.id, episodeId));
      if (ep) {
        await db.update(episodes).set({ status: "failed", error: message }).where(eq(episodes.id, episodeId));
        await logEvent({ seriesId: ep.seriesId, episodeId, stage: jobType, level: "error", message });
      }
    }
  } catch (e) {
    console.error("markFailed error", e);
  }
}

async function runOne(): Promise<boolean> {
  const job = await claimNextJob();
  if (!job) {
    // Hold the slot briefly so idle workers don't hammer the queue.
    await new Promise((r) => setTimeout(r, IDLE_POLL_MS));
    return false;
  }
  const label = `${job.type}(${JSON.stringify(job.payload)}) attempt ${job.attempts}`;
  console.log(`[worker] ▶ ${label}`);
  try {
    await handlers[job.type](job);
    await completeJob(job.id);
    console.log(`[worker] ✓ ${label}`);
  } catch (err) {
    const { retried, message } = await failJob(job, err);
    console.error(`[worker] ✗ ${label}: ${message}${retried ? " (will retry)" : " (terminal)"}`);
    if (!retried) await markFailed(job.type, job.payload, `${job.type} failed: ${message}`);
  }
  return true;
}

async function loop() {
  // Jobs left "running" by a previous worker that died mid-flight can never
  // be claimed again — requeue them at boot (single-worker deployment).
  const { jobs } = await import("@/db/schema");
  const orphaned = await db
    .update(jobs)
    .set({ status: "queued", runAt: new Date() })
    .where(eq(jobs.status, "running"))
    .returning({ id: jobs.id });
  if (orphaned.length) console.log(`[worker] requeued ${orphaned.length} orphaned running job(s)`);

  console.log(
    `[worker] CliffHanger pipeline worker up — provider: ${{ mock: "MOCK (no API spend)", gemini: "Google Gemini", dashscope: "Alibaba Model Studio" }[providerName()]}, concurrency ${CONCURRENCY}`,
  );
  for (;;) {
    if (stopping) break;
    if (active < CONCURRENCY) {
      active++;
      void runOne()
        .catch((e) => console.error("[worker] unexpected", e))
        .finally(() => {
          active--;
        });
      // Brief stagger so a burst of claims hits distinct jobs.
      await new Promise((r) => setTimeout(r, 100));
      continue;
    }
    await new Promise((r) => setTimeout(r, IDLE_POLL_MS));
  }
}

process.on("SIGINT", () => {
  stopping = true;
  console.log("[worker] draining…");
  setTimeout(() => process.exit(0), 2000);
});

loop().catch((e) => {
  console.error(e);
  process.exit(1);
});
