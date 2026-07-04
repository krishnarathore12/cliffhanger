import { db } from "@/db";
import { pipelineEvents } from "@/db/schema";

export async function logEvent(input: {
  seriesId: string;
  episodeId?: string | null;
  stage: string;
  level?: "info" | "warn" | "error";
  message: string;
  data?: Record<string, unknown>;
}) {
  await db.insert(pipelineEvents).values({
    seriesId: input.seriesId,
    episodeId: input.episodeId ?? null,
    stage: input.stage,
    level: input.level ?? "info",
    message: input.message,
    data: input.data,
  });
}
