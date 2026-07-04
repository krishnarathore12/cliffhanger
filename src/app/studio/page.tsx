import Link from "next/link";
import { desc, eq } from "drizzle-orm";
import { db } from "@/db";
import { episodes, series } from "@/db/schema";
import { createSeries } from "@/lib/actions";
import { requireSession } from "@/lib/session";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";

const SERIES_STATUS_COPY: Record<string, string> = {
  drafting: "Writing the plan",
  casting: "Casting characters",
  ready: "In production",
  failed: "Needs attention",
};

export default async function StudioPage() {
  const session = await requireSession();
  const mySeries = await db
    .select()
    .from(series)
    .where(eq(series.userId, session.user.id))
    .orderBy(desc(series.createdAt));

  const episodeCounts = new Map<string, { total: number; ready: number }>();
  for (const s of mySeries) {
    const eps = await db.select().from(episodes).where(eq(episodes.seriesId, s.id));
    episodeCounts.set(s.id, {
      total: eps.length,
      ready: eps.filter((e) => e.status === "ready").length,
    });
  }

  return (
    <main className="mx-auto w-full max-w-6xl flex-1 px-6 py-12">
      <section className="rounded-xl border bg-card p-8">
        <p className="eyebrow">New series</p>
        <h1 className="mt-3 text-3xl font-bold">What&apos;s the story?</h1>
        <p className="mt-2 max-w-xl text-sm text-muted-foreground">
          One premise is enough. The showrunner writes the arc, casts the
          characters, and shoots episode one on its own.
        </p>
        <form action={createSeries} className="mt-6 space-y-4">
          <Textarea
            name="premise"
            required
            minLength={12}
            rows={3}
            placeholder="A night-shift nurse realizes her new patient is the man who disappeared with her sister ten years ago…"
            className="min-h-24 resize-y bg-background text-base"
          />
          <div className="flex flex-wrap items-center justify-between gap-4">
            <label className="flex items-center gap-3 text-sm text-muted-foreground">
              Episodes
              <select
                name="episodeCount"
                defaultValue="3"
                className="h-9 rounded-md border bg-background px-3 text-sm text-foreground"
              >
                <option value="1">1 exhaustive short</option>
                <option value="2">2</option>
                <option value="3">3</option>
                <option value="4">4</option>
                <option value="5">5</option>
                <option value="6">6</option>
              </select>
            </label>
            <Button type="submit" size="lg" className="font-semibold">
              Greenlight the series
            </Button>
          </div>
        </form>
      </section>

      <section className="mt-14">
        <div className="flex items-baseline justify-between">
          <h2 className="text-xl font-bold">Your slate</h2>
          <span className="font-mono text-xs text-muted-foreground">
            {mySeries.length} {mySeries.length === 1 ? "series" : "series"}
          </span>
        </div>
        {mySeries.length === 0 ? (
          <div className="mt-6 rounded-xl border border-dashed p-12 text-center text-sm text-muted-foreground">
            Nothing in production yet. Greenlight your first series above.
          </div>
        ) : (
          <div className="mt-6 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {mySeries.map((s) => {
              const counts = episodeCounts.get(s.id);
              return (
                <Link
                  key={s.id}
                  href={`/studio/series/${s.id}`}
                  className="group rounded-xl border bg-card p-6 transition-colors hover:border-primary/60"
                >
                  <div className="flex items-start justify-between gap-3">
                    <h3 className="font-heading text-lg font-bold leading-snug">{s.title}</h3>
                    <Badge
                      variant={s.status === "failed" ? "destructive" : "secondary"}
                      className="shrink-0 font-mono text-[10px] uppercase tracking-wider"
                    >
                      {SERIES_STATUS_COPY[s.status] ?? s.status}
                    </Badge>
                  </div>
                  <p className="mt-3 line-clamp-2 text-sm text-muted-foreground">
                    {s.logline ?? s.premise}
                  </p>
                  <p className="mt-5 font-mono text-xs text-muted-foreground">
                    {counts?.ready ?? 0}/{counts?.total || s.episodeCount} episodes ready
                  </p>
                </Link>
              );
            })}
          </div>
        )}
      </section>
    </main>
  );
}
