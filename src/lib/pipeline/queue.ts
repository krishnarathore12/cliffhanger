import { and, asc, eq, lte, sql } from "drizzle-orm";
import { db } from "@/db";
import { jobs } from "@/db/schema";

export type JobType = (typeof jobs.$inferSelect)["type"];
export type Job = typeof jobs.$inferSelect;

export async function enqueue(
  type: JobType,
  payload: Record<string, string | number>,
  opts: { delayMs?: number; maxAttempts?: number } = {},
) {
  const [job] = await db
    .insert(jobs)
    .values({
      type,
      payload,
      runAt: new Date(Date.now() + (opts.delayMs ?? 0)),
      // Video generation hits stochastic safety-filter rejections that pass
      // on retry — give it more headroom than other job types.
      maxAttempts: opts.maxAttempts ?? (type === "generate_shot" ? 6 : 3),
    })
    .returning();
  return job;
}

/**
 * Claim the next runnable job with FOR UPDATE SKIP LOCKED so multiple worker
 * processes never double-claim.
 */
export async function claimNextJob(): Promise<Job | null> {
  return db.transaction(async (tx) => {
    const [job] = await tx
      .select()
      .from(jobs)
      .where(and(eq(jobs.status, "queued"), lte(jobs.runAt, new Date())))
      .orderBy(asc(jobs.runAt))
      .limit(1)
      .for("update", { skipLocked: true });
    if (!job) return null;
    await tx
      .update(jobs)
      .set({ status: "running", attempts: sql`${jobs.attempts} + 1` })
      .where(eq(jobs.id, job.id));
    return { ...job, status: "running" as const, attempts: job.attempts + 1 };
  });
}

export async function completeJob(id: string) {
  await db.update(jobs).set({ status: "done" }).where(eq(jobs.id, id));
}

/** Retry with backoff until maxAttempts, then mark failed. */
export async function failJob(job: Job, error: unknown) {
  const message = error instanceof Error ? error.message : String(error);
  if (job.attempts >= job.maxAttempts) {
    await db
      .update(jobs)
      .set({ status: "failed", lastError: message })
      .where(eq(jobs.id, job.id));
    return { retried: false, message };
  }
  const backoffMs = Math.min(60_000, 5_000 * 2 ** (job.attempts - 1));
  await db
    .update(jobs)
    .set({
      status: "queued",
      lastError: message,
      runAt: new Date(Date.now() + backoffMs),
    })
    .where(eq(jobs.id, job.id));
  return { retried: true, message };
}
