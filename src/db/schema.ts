import {
  pgTable,
  text,
  timestamp,
  integer,
  real,
  boolean,
  jsonb,
  index,
} from "drizzle-orm/pg-core";
import { user } from "./auth-schema";

export * from "./auth-schema";

const id = () =>
  text("id")
    .primaryKey()
    .$defaultFn(() => crypto.randomUUID());

const createdAt = () => timestamp("created_at").defaultNow().notNull();
const updatedAt = () =>
  timestamp("updated_at")
    .defaultNow()
    .$onUpdate(() => new Date())
    .notNull();

/**
 * A series is born from a single prompt. Everything else — characters,
 * episodes, shots, clips, renders — hangs off it.
 */
export const series = pgTable("series", {
  id: id(),
  userId: text("user_id")
    .notNull()
    .references(() => user.id, { onDelete: "cascade" }),
  title: text("title").notNull(),
  premise: text("premise").notNull(), // the original one-line prompt
  logline: text("logline"), // Qwen-expanded pitch
  visualStyle: text("visual_style"), // style prompt fragment appended to all generations
  episodeCount: integer("episode_count").default(3).notNull(),
  status: text("status", {
    enum: ["drafting", "casting", "ready", "failed"],
  })
    .default("drafting")
    .notNull(),
  error: text("error"),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
});

/**
 * Character bible entry: identity that must survive across every episode.
 * referenceImages anchor the face for HappyHorse subject-to-video and are
 * the ground truth the Qwen-VL verifier scores against.
 */
export const characters = pgTable("characters", {
  id: id(),
  seriesId: text("series_id")
    .notNull()
    .references(() => series.id, { onDelete: "cascade" }),
  name: text("name").notNull(),
  role: text("role"), // protagonist, antagonist, ...
  appearance: text("appearance").notNull(), // canonical visual description
  voice: text("voice"), // speech style note passed to video gen
  referenceImages: jsonb("reference_images")
    .$type<{ url: string; kind: "portrait" | "profile" | "full-body" }[]>()
    .default([])
    .notNull(),
  status: text("status", {
    enum: ["pending", "generating", "ready", "failed"],
  })
    .default("pending")
    .notNull(),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
});

export const episodes = pgTable(
  "episodes",
  {
    id: id(),
    seriesId: text("series_id")
      .notNull()
      .references(() => series.id, { onDelete: "cascade" }),
    index: integer("index").notNull(), // 1-based episode number
    title: text("title").notNull(),
    hook: text("hook"), // first-3-seconds hook line
    cliffhanger: text("cliffhanger"), // the card copy that ends the episode
    status: text("status", {
      enum: [
        "planned",
        "scripting",
        "generating",
        "verifying",
        "assembling",
        "ready",
        "failed",
      ],
    })
      .default("planned")
      .notNull(),
    error: text("error"),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [index("episodes_series_idx").on(t.seriesId)],
);

/**
 * One entry in the structured shot list Qwen produces: scene, dialogue,
 * camera direction. Each shot becomes one HappyHorse generation.
 */
export const shots = pgTable(
  "shots",
  {
    id: id(),
    episodeId: text("episode_id")
      .notNull()
      .references(() => episodes.id, { onDelete: "cascade" }),
    index: integer("index").notNull(),
    scene: text("scene").notNull(), // visual description of the shot
    dialogue: text("dialogue"), // spoken line, lip-synced by HappyHorse
    camera: text("camera"), // camera direction
    characterIds: jsonb("character_ids").$type<string[]>().default([]).notNull(),
    durationSec: real("duration_sec").default(5).notNull(),
    status: text("status", {
      enum: ["pending", "generating", "verifying", "approved", "failed"],
    })
      .default("pending")
      .notNull(),
    attempts: integer("attempts").default(0).notNull(),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [index("shots_episode_idx").on(t.episodeId)],
);

/**
 * One generation attempt for a shot. Multiple clips per shot when the
 * verifier rejects for character drift and we regenerate.
 */
export const clips = pgTable(
  "clips",
  {
    id: id(),
    shotId: text("shot_id")
      .notNull()
      .references(() => shots.id, { onDelete: "cascade" }),
    attempt: integer("attempt").notNull(),
    providerTaskId: text("provider_task_id"), // HappyHorse async task id
    videoUrl: text("video_url"), // provider URL (expires in 24h)
    localPath: text("local_path"), // downloaded copy under MEDIA_DIR
    verifierScore: real("verifier_score"), // 0-100 identity-consistency score
    verifierNotes: text("verifier_notes"),
    passed: boolean("passed"),
    status: text("status", {
      enum: ["queued", "rendering", "verifying", "passed", "rejected", "failed"],
    })
      .default("queued")
      .notNull(),
    error: text("error"),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [index("clips_shot_idx").on(t.shotId)],
);

/**
 * Final Remotion output: one row per platform variant per episode.
 */
export const renders = pgTable(
  "renders",
  {
    id: id(),
    episodeId: text("episode_id")
      .notNull()
      .references(() => episodes.id, { onDelete: "cascade" }),
    platform: text("platform", {
      enum: ["tiktok", "shorts", "reels"],
    }).notNull(),
    localPath: text("local_path"),
    status: text("status", {
      enum: ["queued", "rendering", "ready", "failed"],
    })
      .default("queued")
      .notNull(),
    error: text("error"),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [index("renders_episode_idx").on(t.episodeId)],
);

/**
 * Durable job queue consumed by the worker process. Postgres-backed so the
 * whole system needs no extra infrastructure.
 */
export const jobs = pgTable(
  "jobs",
  {
    id: id(),
    type: text("type", {
      enum: [
        "plan_series", // premise -> logline, characters, episode outlines
        "cast_characters", // Qwen-Image reference sheets
        "script_episode", // episode outline -> structured shot list
        "generate_shot", // HappyHorse subject-to-video + poll
        "verify_clip", // Qwen-VL score vs character bible
        "assemble_episode", // Remotion x3 platform variants
      ],
    }).notNull(),
    payload: jsonb("payload").$type<Record<string, string | number>>().notNull(),
    status: text("status", {
      enum: ["queued", "running", "done", "failed"],
    })
      .default("queued")
      .notNull(),
    runAt: timestamp("run_at").defaultNow().notNull(),
    attempts: integer("attempts").default(0).notNull(),
    maxAttempts: integer("max_attempts").default(3).notNull(),
    lastError: text("last_error"),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [index("jobs_status_run_at_idx").on(t.status, t.runAt)],
);

/**
 * Human-readable pipeline activity feed, streamed to the episode page.
 */
export const pipelineEvents = pgTable(
  "pipeline_events",
  {
    id: id(),
    seriesId: text("series_id")
      .notNull()
      .references(() => series.id, { onDelete: "cascade" }),
    episodeId: text("episode_id"),
    stage: text("stage").notNull(), // plan | cast | script | generate | verify | assemble
    level: text("level", { enum: ["info", "warn", "error"] })
      .default("info")
      .notNull(),
    message: text("message").notNull(),
    data: jsonb("data").$type<Record<string, unknown>>(),
    createdAt: createdAt(),
  },
  (t) => [index("events_series_idx").on(t.seriesId, t.createdAt)],
);
