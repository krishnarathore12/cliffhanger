import { and, asc, desc, eq } from "drizzle-orm";
import { db } from "@/db";
import { characters, clips, episodes, renders, series, shots } from "@/db/schema";
import { getProviders } from "@/lib/providers";
import { mediaPath } from "@/lib/media";
import { logEvent } from "./events";
import { enqueue, type Job } from "./queue";

const MAX_SHOT_ATTEMPTS = Number(process.env.MAX_SHOT_ATTEMPTS ?? 3);

function str(payload: Job["payload"], key: string): string {
  const v = payload[key];
  if (typeof v !== "string" || !v) throw new Error(`Job payload missing "${key}"`);
  return v;
}

/** premise -> series plan: logline, character bible entries, episode outlines */
async function planSeries(job: Job) {
  const seriesId = str(job.payload, "seriesId");
  const [s] = await db.select().from(series).where(eq(series.id, seriesId));
  if (!s) throw new Error(`Series ${seriesId} not found`);

  await logEvent({ seriesId, stage: "plan", message: "Expanding premise into a series plan…" });
  const plan = await getProviders().text.planSeries(s.premise, s.episodeCount);

  await db
    .update(series)
    .set({ title: plan.title, logline: plan.logline, visualStyle: plan.visualStyle, status: "casting" })
    .where(eq(series.id, seriesId));
  for (const c of plan.characters) {
    await db.insert(characters).values({ seriesId, ...c });
  }
  for (const [i, e] of plan.episodes.entries()) {
    await db.insert(episodes).values({
      seriesId,
      index: i + 1,
      title: e.title,
      hook: e.hook,
      cliffhanger: e.cliffhanger,
    });
  }
  await logEvent({
    seriesId,
    stage: "plan",
    message: `Plan ready: "${plan.title}" — ${plan.characters.length} recurring characters, ${plan.episodes.length} episodes.`,
  });
  await enqueue("cast_characters", { seriesId });
}

/** Qwen-Image builds the persistent character bible reference sheets. */
async function castCharacters(job: Job) {
  const seriesId = str(job.payload, "seriesId");
  const [s] = await db.select().from(series).where(eq(series.id, seriesId));
  if (!s) throw new Error(`Series ${seriesId} not found`);
  const cast = await db.select().from(characters).where(eq(characters.seriesId, seriesId));
  const providers = getProviders();

  for (const c of cast) {
    if (c.status === "ready") continue;
    await db.update(characters).set({ status: "generating" }).where(eq(characters.id, c.id));
    await logEvent({ seriesId, stage: "cast", message: `Casting ${c.name}: generating reference sheet…` });
    const kinds = ["portrait", "full-body"] as const;
    const refs: { url: string; kind: (typeof kinds)[number] }[] = [];
    for (const kind of kinds) {
      const outPath = await mediaPath("series", seriesId, "characters", c.id, `${kind}.png`);
      const { localPath } = await providers.image.generateCharacterImage({
        name: c.name,
        appearance: c.appearance,
        visualStyle: s.visualStyle ?? "",
        kind,
        outPath,
      });
      refs.push({ url: localPath, kind });
    }
    await db
      .update(characters)
      .set({ referenceImages: refs, status: "ready" })
      .where(eq(characters.id, c.id));
    await logEvent({ seriesId, stage: "cast", message: `${c.name} locked into the character bible.` });
  }

  await db.update(series).set({ status: "ready" }).where(eq(series.id, seriesId));
  const [firstEpisode] = await db
    .select()
    .from(episodes)
    .where(and(eq(episodes.seriesId, seriesId), eq(episodes.index, 1)));
  if (firstEpisode && firstEpisode.status === "planned") {
    await enqueue("script_episode", { episodeId: firstEpisode.id });
  }
}

/** Episode outline -> hook-first structured shot list. */
async function scriptEpisode(job: Job) {
  const episodeId = str(job.payload, "episodeId");
  const [ep] = await db.select().from(episodes).where(eq(episodes.id, episodeId));
  if (!ep) throw new Error(`Episode ${episodeId} not found`);
  const [s] = await db.select().from(series).where(eq(series.id, ep.seriesId));
  const cast = await db.select().from(characters).where(eq(characters.seriesId, ep.seriesId));

  await db.update(episodes).set({ status: "scripting" }).where(eq(episodes.id, episodeId));
  await logEvent({
    seriesId: ep.seriesId,
    episodeId,
    stage: "script",
    message: `Writing shot list for "${ep.title}"…`,
  });

  const plan = await getProviders().text.scriptEpisode({
    seriesTitle: s.title,
    logline: s.logline ?? "",
    visualStyle: s.visualStyle ?? "",
    episode: {
      title: ep.title,
      hook: ep.hook ?? "",
      cliffhanger: ep.cliffhanger ?? "",
      synopsis: "",
    },
    episodeIndex: ep.index,
    characters: cast.map((c) => ({ name: c.name, appearance: c.appearance, voice: c.voice ?? "" })),
    shotCount: 6,
  });

  const byName = new Map(cast.map((c) => [c.name.toLowerCase(), c.id]));
  let firstShotId: string | null = null;
  for (const [i, shot] of plan.entries()) {
    const characterIds = shot.characterNames
      .map((n) => byName.get(n.toLowerCase()))
      .filter((v): v is string => Boolean(v));
    const [row] = await db
      .insert(shots)
      .values({
        episodeId,
        index: i + 1,
        scene: shot.scene,
        dialogue: shot.dialogue,
        camera: shot.camera,
        characterIds,
        durationSec: shot.durationSec,
      })
      .returning();
    firstShotId ??= row.id;
  }
  // Shots generate sequentially so each one can chain the previous shot's
  // last frame as a continuity reference; verify_clip enqueues the next.
  if (firstShotId) await enqueue("generate_shot", { shotId: firstShotId });
  await db.update(episodes).set({ status: "generating" }).where(eq(episodes.id, episodeId));
  await logEvent({
    seriesId: ep.seriesId,
    episodeId,
    stage: "script",
    message: `Shot list locked: ${plan.length} shots. Rolling cameras.`,
  });
}

/** One HappyHorse subject-to-video generation for one shot. */
async function generateShot(job: Job) {
  const shotId = str(job.payload, "shotId");
  const [shot] = await db.select().from(shots).where(eq(shots.id, shotId));
  if (!shot) throw new Error(`Shot ${shotId} not found`);
  const [ep] = await db.select().from(episodes).where(eq(episodes.id, shot.episodeId));
  const [s] = await db.select().from(series).where(eq(series.id, ep.seriesId));
  const cast = await db.select().from(characters).where(eq(characters.seriesId, ep.seriesId));
  const inShot = cast.filter((c) => shot.characterIds.includes(c.id));
  const featured = inShot.length ? inShot : cast;

  const attempt = shot.attempts + 1;
  await db
    .update(shots)
    .set({ status: "generating", attempts: attempt })
    .where(eq(shots.id, shotId));
  await logEvent({
    seriesId: ep.seriesId,
    episodeId: ep.id,
    stage: "generate",
    message: `Shot ${shot.index}: HappyHorse subject-to-video, attempt ${attempt}…`,
  });

  // Reference images anchor identity; [Image N] tokens must match media order.
  const referenceImageUrls: string[] = [];
  const anchors: string[] = [];
  for (const c of featured) {
    const startIndex = referenceImageUrls.length + 1;
    const imgs = c.referenceImages.slice(0, 2);
    referenceImageUrls.push(...imgs.map((r) => r.url));
    if (imgs.length) {
      anchors.push(
        `${c.name} is the person shown in [Image ${startIndex}]${imgs.length > 1 ? ` and [Image ${startIndex + 1}]` : ""} (${c.appearance}).`,
      );
    }
  }

  const prompt = [
    `Vertical 9:16 cinematic shot. ${shot.scene}`,
    `Camera: ${shot.camera}.`,
    anchors.join(" "),
    `Style: ${s.visualStyle ?? "cinematic realism"}.`,
  ].join(" ");

  // Continuity: hand the video model the previous shot's closing frame.
  // Veo can't combine this with identity references, so when a continuity
  // take gets rejected for drift, even-numbered attempts fall back to the
  // character bible and the verifier picks the winning take.
  let continuityFramePath: string | null = null;
  if (shot.index > 1 && attempt % 2 === 1) {
    const [prevShot] = await db
      .select()
      .from(shots)
      .where(and(eq(shots.episodeId, shot.episodeId), eq(shots.index, shot.index - 1)));
    if (prevShot) {
      const prevTakes = await db
        .select()
        .from(clips)
        .where(and(eq(clips.shotId, prevShot.id), eq(clips.status, "passed")))
        .orderBy(desc(clips.verifierScore));
      const prevClip = prevTakes.find((t) => t.localPath);
      if (prevClip?.localPath) {
        try {
          const { extractLastFrame } = await import("@/lib/remotion/render");
          const framePath = await mediaPath(
            "series",
            s.id,
            "episodes",
            ep.id,
            "shots",
            shotId,
            "continuity-from-previous.jpg",
          );
          continuityFramePath = await extractLastFrame(prevClip.localPath, framePath);
        } catch (err) {
          // Continuity is best-effort; never block the shot on it.
          console.warn(`continuity frame extraction failed for shot ${shot.index}:`, err);
        }
      }
    }
  }

  const outPath = await mediaPath(
    "series",
    s.id,
    "episodes",
    ep.id,
    "shots",
    shotId,
    `attempt-${attempt}.mp4`,
  );

  const [clip] = await db
    .insert(clips)
    .values({ shotId, attempt, status: "rendering" })
    .returning();

  try {
    const result = await getProviders().video.generateClip({
      prompt,
      dialogue: shot.dialogue,
      referenceImageUrls: referenceImageUrls.slice(0, 9),
      continuityFramePath,
      durationSec: shot.durationSec,
      outPath,
    });
    await db
      .update(clips)
      .set({
        localPath: result.localPath,
        videoUrl: result.videoUrl,
        providerTaskId: result.providerTaskId,
        status: "verifying",
      })
      .where(eq(clips.id, clip.id));
    // The model may generate longer than scripted (Veo pins reference-image
    // shots to 8s). Assembly must use the real duration or clips get cut off.
    try {
      const { probeDurationSec } = await import("@/lib/remotion/render");
      const actualSec = await probeDurationSec(result.localPath);
      if (actualSec > 0.5 && Math.abs(actualSec - shot.durationSec) > 0.25) {
        await db.update(shots).set({ durationSec: actualSec }).where(eq(shots.id, shotId));
      }
    } catch (err) {
      console.warn(`duration probe failed for shot ${shot.index}:`, err);
    }
  } catch (err) {
    await db
      .update(clips)
      .set({ status: "failed", error: err instanceof Error ? err.message : String(err) })
      .where(eq(clips.id, clip.id));
    throw err;
  }

  await db.update(shots).set({ status: "verifying" }).where(eq(shots.id, shotId));
  await enqueue("verify_clip", { clipId: clip.id });
}

/** Qwen-VL scores the clip against the character bible; drift => regenerate. */
async function verifyClip(job: Job) {
  const clipId = str(job.payload, "clipId");
  const [clip] = await db.select().from(clips).where(eq(clips.id, clipId));
  if (!clip?.localPath) throw new Error(`Clip ${clipId} not found or has no media`);
  const [shot] = await db.select().from(shots).where(eq(shots.id, clip.shotId));
  const [ep] = await db.select().from(episodes).where(eq(episodes.id, shot.episodeId));
  const cast = await db.select().from(characters).where(eq(characters.seriesId, ep.seriesId));
  const featured = cast.filter((c) => shot.characterIds.includes(c.id));

  await logEvent({
    seriesId: ep.seriesId,
    episodeId: ep.id,
    stage: "verify",
    message: `Shot ${shot.index}: verifying identity against the character bible…`,
  });

  const verdict = await getProviders().verifier.verifyClip({
    clipPath: clip.localPath,
    clipUrl: clip.videoUrl,
    references: (featured.length ? featured : cast).map((c) => ({
      characterName: c.name,
      appearance: c.appearance,
      imageUrls: c.referenceImages.map((r) => r.url),
    })),
  });

  await db
    .update(clips)
    .set({
      verifierScore: verdict.score,
      verifierNotes: verdict.notes,
      passed: verdict.passed,
      status: verdict.passed ? "passed" : "rejected",
    })
    .where(eq(clips.id, clipId));

  if (verdict.passed) {
    await db.update(shots).set({ status: "approved" }).where(eq(shots.id, shot.id));
    await logEvent({
      seriesId: ep.seriesId,
      episodeId: ep.id,
      stage: "verify",
      message: `Shot ${shot.index}: passed at ${Math.round(verdict.score)}/100.`,
    });
  } else if (shot.attempts < MAX_SHOT_ATTEMPTS) {
    await logEvent({
      seriesId: ep.seriesId,
      episodeId: ep.id,
      stage: "verify",
      level: "warn",
      message: `Shot ${shot.index}: character drift detected (${Math.round(verdict.score)}/100) — regenerating. ${verdict.notes}`,
    });
    await enqueue("generate_shot", { shotId: shot.id });
    return;
  } else {
    // Out of attempts: keep the best-scoring take rather than blocking the episode.
    const takes = await db
      .select()
      .from(clips)
      .where(eq(clips.shotId, shot.id))
      .orderBy(desc(clips.verifierScore));
    const best = takes.find((t) => t.localPath);
    if (!best) throw new Error(`Shot ${shot.id}: no usable takes after ${shot.attempts} attempts`);
    await db.update(clips).set({ passed: true, status: "passed" }).where(eq(clips.id, best.id));
    await db.update(shots).set({ status: "approved" }).where(eq(shots.id, shot.id));
    await logEvent({
      seriesId: ep.seriesId,
      episodeId: ep.id,
      stage: "verify",
      level: "warn",
      message: `Shot ${shot.index}: out of retries — using best take (${Math.round(best.verifierScore ?? 0)}/100).`,
    });
  }

  // Sequential chain: this shot is approved, so the next pending shot can
  // now generate with this one's last frame as its continuity reference.
  const [nextShot] = await db
    .select()
    .from(shots)
    .where(and(eq(shots.episodeId, ep.id), eq(shots.index, shot.index + 1)));
  if (nextShot?.status === "pending") {
    await enqueue("generate_shot", { shotId: nextShot.id });
  }

  // If every shot is approved, move to assembly.
  const allShots = await db.select().from(shots).where(eq(shots.episodeId, ep.id));
  if (allShots.length && allShots.every((sh) => sh.status === "approved")) {
    await db.update(episodes).set({ status: "assembling" }).where(eq(episodes.id, ep.id));
    await enqueue("assemble_episode", { episodeId: ep.id });
  }
}

/** Remotion: deterministic assembly into three platform-formatted variants. */
async function assembleEpisode(job: Job) {
  const episodeId = str(job.payload, "episodeId");
  const [ep] = await db.select().from(episodes).where(eq(episodes.id, episodeId));
  if (!ep) throw new Error(`Episode ${episodeId} not found`);
  const [s] = await db.select().from(series).where(eq(series.id, ep.seriesId));
  const shotRows = await db
    .select()
    .from(shots)
    .where(eq(shots.episodeId, episodeId))
    .orderBy(asc(shots.index));

  const { renderEpisodeVariant, rendererUrlFor } = await import("@/lib/remotion/render");

  const shotProps = [];
  for (const shot of shotRows) {
    const takes = await db
      .select()
      .from(clips)
      .where(and(eq(clips.shotId, shot.id), eq(clips.status, "passed")))
      .orderBy(desc(clips.verifierScore));
    const best = takes.find((t) => t.localPath);
    if (!best?.localPath) {
      // Never block the cut on a missing take — omit the shot and say so.
      await logEvent({
        seriesId: ep.seriesId,
        episodeId,
        stage: "assemble",
        level: "warn",
        message: `Shot ${shot.index}: no approved take — omitted from the final cut.`,
      });
      continue;
    }
    shotProps.push({
      src: await rendererUrlFor(best.localPath),
      scene: shot.scene,
      dialogue: shot.dialogue,
      durationSec: shot.durationSec,
    });
  }
  if (!shotProps.length) throw new Error("No approved takes to assemble");

  // RENDER_PLATFORMS limits which variants render (e.g. "shorts" while iterating).
  const allPlatforms = ["tiktok", "shorts", "reels"] as const;
  const enabled = (process.env.RENDER_PLATFORMS ?? "tiktok,shorts,reels")
    .split(",")
    .map((p) => p.trim().toLowerCase());
  const platforms = allPlatforms.filter((p) => enabled.includes(p));
  for (const platform of platforms) {
    await logEvent({
      seriesId: ep.seriesId,
      episodeId,
      stage: "assemble",
      message: `Remotion: rendering ${platform} variant…`,
    });
    const outPath = await mediaPath("series", s.id, "episodes", episodeId, "renders", `${platform}.mp4`);
    const [render] = await db
      .insert(renders)
      .values({ episodeId, platform, status: "rendering" })
      .returning();
    try {
      await renderEpisodeVariant(
        {
          platform,
          seriesTitle: s.title,
          episodeIndex: ep.index,
          episodeTitle: ep.title,
          hook: ep.hook ?? "",
          cliffhanger: ep.cliffhanger ?? "",
          shots: shotProps,
        },
        outPath,
      );
      await db
        .update(renders)
        .set({ localPath: outPath, status: "ready" })
        .where(eq(renders.id, render.id));
    } catch (err) {
      await db
        .update(renders)
        .set({ status: "failed", error: err instanceof Error ? err.message : String(err) })
        .where(eq(renders.id, render.id));
      throw err;
    }
  }

  await db.update(episodes).set({ status: "ready" }).where(eq(episodes.id, episodeId));
  await logEvent({
    seriesId: ep.seriesId,
    episodeId,
    stage: "assemble",
    message: `Episode ${ep.index} is platform-ready: TikTok, Shorts, and Reels variants rendered.`,
  });
}

export const handlers: Record<Job["type"], (job: Job) => Promise<void>> = {
  plan_series: planSeries,
  cast_characters: castCharacters,
  script_episode: scriptEpisode,
  generate_shot: generateShot,
  verify_clip: verifyClip,
  assemble_episode: assembleEpisode,
};
