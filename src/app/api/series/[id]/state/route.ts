import { and, asc, desc, eq, inArray } from "drizzle-orm";
import { headers } from "next/headers";
import { auth } from "@/lib/auth";
import { db } from "@/db";
import {
  characters,
  clips,
  episodes,
  pipelineEvents,
  renders,
  series,
  shots,
} from "@/db/schema";
import { mediaUrl } from "@/lib/media";

/**
 * Aggregate live state for a series — the studio page polls this while the
 * pipeline runs.
 */
export async function GET(
  _req: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const session = await auth.api.getSession({ headers: await headers() });
  if (!session) return Response.json({ error: "unauthorized" }, { status: 401 });
  const { id } = await params;

  const [s] = await db
    .select()
    .from(series)
    .where(and(eq(series.id, id), eq(series.userId, session.user.id)));
  if (!s) return Response.json({ error: "not found" }, { status: 404 });

  const cast = await db.select().from(characters).where(eq(characters.seriesId, id));
  const eps = await db
    .select()
    .from(episodes)
    .where(eq(episodes.seriesId, id))
    .orderBy(asc(episodes.index));
  const epIds = eps.map((e) => e.id);
  const shotRows = epIds.length
    ? await db.select().from(shots).where(inArray(shots.episodeId, epIds)).orderBy(asc(shots.index))
    : [];
  const shotIds = shotRows.map((sh) => sh.id);
  const clipRows = shotIds.length
    ? await db.select().from(clips).where(inArray(clips.shotId, shotIds)).orderBy(asc(clips.attempt))
    : [];
  const renderRows = epIds.length
    ? await db.select().from(renders).where(inArray(renders.episodeId, epIds))
    : [];
  const events = await db
    .select()
    .from(pipelineEvents)
    .where(eq(pipelineEvents.seriesId, id))
    .orderBy(desc(pipelineEvents.createdAt))
    .limit(40);

  return Response.json({
    series: { ...s, error: s.error },
    characters: cast.map((c) => ({
      ...c,
      referenceImages: c.referenceImages.map((r) => ({ ...r, url: mediaUrl(r.url) })),
    })),
    episodes: eps,
    shots: shotRows,
    clips: clipRows.map((c) => ({
      ...c,
      mediaUrl: c.localPath ? mediaUrl(c.localPath) : null,
      localPath: undefined,
    })),
    renders: renderRows.map((r) => ({
      ...r,
      mediaUrl: r.localPath ? mediaUrl(r.localPath) : null,
      localPath: undefined,
    })),
    events,
  });
}
