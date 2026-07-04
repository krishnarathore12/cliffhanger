import { notFound } from "next/navigation";
import { and, eq } from "drizzle-orm";
import { db } from "@/db";
import { series } from "@/db/schema";
import { requireSession } from "@/lib/session";
import { SeriesWorkspace } from "@/components/studio/workspace";

export default async function SeriesPage({ params }: { params: Promise<{ id: string }> }) {
  const session = await requireSession();
  const { id } = await params;
  const [s] = await db
    .select({ id: series.id })
    .from(series)
    .where(and(eq(series.id, id), eq(series.userId, session.user.id)));
  if (!s) notFound();
  return <SeriesWorkspace seriesId={id} />;
}
