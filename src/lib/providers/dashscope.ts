import { z } from "zod";
import { env } from "@/lib/env";
import { downloadTo, fileToDataUrl, imageToCompactDataUrl } from "@/lib/media";
import type {
  ImageGenProvider,
  SeriesPlan,
  ShotPlan,
  TextGenProvider,
  VerifierProvider,
  VideoGenProvider,
} from "./types";

const TEXT_MODEL = process.env.QWEN_TEXT_MODEL ?? "qwen3.7-plus";
const IMAGE_MODEL = process.env.QWEN_IMAGE_MODEL ?? "qwen-image-2.0";
const VIDEO_MODEL = process.env.HAPPYHORSE_MODEL ?? "happyhorse-1.1-r2v";
const VL_MODEL = process.env.QWEN_VL_MODEL ?? "qwen3-vl-plus";
const VIDEO_RESOLUTION = process.env.HAPPYHORSE_RESOLUTION ?? "720P";
const VERIFIER_PASS_THRESHOLD = Number(process.env.VERIFIER_PASS_THRESHOLD ?? 80);

function authHeaders(extra: Record<string, string> = {}) {
  return {
    "Content-Type": "application/json",
    Authorization: `Bearer ${env.apiKey}`,
    ...extra,
  };
}

async function chatJson<T>(schema: z.ZodType<T>, system: string, userContent: unknown): Promise<T> {
  const res = await fetch(`${env.openAiBase}/chat/completions`, {
    method: "POST",
    headers: authHeaders(),
    body: JSON.stringify({
      model: TEXT_MODEL,
      messages: [
        { role: "system", content: system },
        { role: "user", content: userContent },
      ],
      // Model Studio requires the word "JSON" in a message for json_object mode;
      // every system prompt below satisfies that.
      response_format: { type: "json_object" },
    }),
  });
  if (!res.ok) throw new Error(`Qwen chat failed ${res.status}: ${await res.text()}`);
  const body = await res.json();
  const raw = body.choices?.[0]?.message?.content;
  if (typeof raw !== "string") throw new Error("Qwen returned no content");
  return schema.parse(JSON.parse(raw));
}

const seriesPlanSchema = z.object({
  title: z.string(),
  logline: z.string(),
  visualStyle: z.string(),
  characters: z
    .array(
      z.object({
        name: z.string(),
        role: z.string(),
        appearance: z.string(),
        voice: z.string(),
      }),
    )
    .min(1)
    .max(4),
  episodes: z.array(
    z.object({
      title: z.string(),
      hook: z.string(),
      cliffhanger: z.string(),
      synopsis: z.string(),
    }),
  ),
});

const shotListSchema = z.object({
  shots: z
    .array(
      z.object({
        scene: z.string(),
        dialogue: z.string().nullable(),
        camera: z.string(),
        characterNames: z.array(z.string()),
        durationSec: z.number().min(3).max(10),
      }),
    )
    .min(3)
    .max(10),
});

export const dashscopeText: TextGenProvider = {
  async planSeries(premise, episodeCount) {
    const formatRule =
      episodeCount === 1
        ? `Make this a single exhaustive short: exactly 1 self-contained episode with a complete beginning, escalation, reveal, and ending. The "cliffhanger" field is the final closing-card payoff/resolution, not a tease for another episode.`
        : `Every episode must end unresolved. Keep visual, third-person narrated drama that works in 30-60 seconds.`;
    const episodeFieldRule =
      episodeCount === 1
        ? `exactly 1 episode; its "hook" is a first-3-seconds on-screen line and its "cliffhanger" is the final closing-card payoff/resolution`
        : `exactly ${episodeCount} episodes; each "hook" is a first-3-seconds on-screen line; each "cliffhanger" ends the episode mid-tension and teases the next`;
    return chatJson(
      seriesPlanSchema,
      `You are a showrunner for serialized short-form vertical video (TikTok/Shorts/Reels).
Expand the user's premise into a series plan. Respond in JSON with exactly this shape:
{"title": string (catchy, <=40 chars), "logline": string (one sentence),
 "visualStyle": string (one cinematography/style sentence used as a prompt fragment for every generated image and clip),
 "characters": [{"name","role","appearance","voice"}] (2-3 recurring characters; "appearance" is an exhaustive visual description — age, face, hair, build, wardrobe — that must stay identical across episodes),
 "episodes": [{"title","hook","cliffhanger","synopsis"}] (${episodeFieldRule})}.
${formatRule}`,
      `Premise: ${premise}`,
    );
  },

  async scriptEpisode(input) {
    const storyShape =
      input.episodeCount === 1
        ? `This is the only episode. Make it exhaustive and self-contained: the shots must cover setup, complication, investigation/escalation, reveal, consequence, and a final payoff. The last shot should resolve the central premise with a memorable final image.`
        : `This is episode ${input.episodeIndex} of ${input.episodeCount}. The last shot lands on the cliffhanger and leaves the story unresolved.`;
    const plan = await chatJson(
      shotListSchema,
      `You are writing a hook-first shot list for one episode of a narrated serialized vertical short.
Respond in JSON: {"shots": [{"scene", "dialogue", "camera", "characterNames", "durationSec"}]}.
Rules: ${input.episodeCount === 1 ? "7-9" : "5-7"} shots; shot 1 opens mid-action and visualizes the hook; "scene" is a vivid single-shot visual description; "dialogue" is actually narrator voiceover text, not character dialogue. Write it in third person only, like an omniscient narrator describing what the character realizes, fears, or discovers. Do not write quoted speech, first person, direct address, or lines that characters say to each other. Use null only for a fully silent visual beat; otherwise provide one short narration sentence. "camera" is a concrete direction (e.g. "slow push-in, handheld"); "characterNames" lists which of the recurring characters appear (use exact names); "durationSec" is 3-8 seconds (integers). ${storyShape}`,
      JSON.stringify({
        series: input.seriesTitle,
        logline: input.logline,
        visualStyle: input.visualStyle,
        episodeNumber: input.episodeIndex,
        episodeCount: input.episodeCount,
        episode: input.episode,
        characters: input.characters,
        targetShotCount: input.shotCount,
      }),
    );
    return plan.shots satisfies ShotPlan[];
  },
};

export const dashscopeImage: ImageGenProvider = {
  async generateCharacterImage({ name, appearance, visualStyle, kind, outPath }) {
    const framing =
      kind === "portrait"
        ? "head-and-shoulders portrait, facing camera, neutral expression, even studio lighting"
        : kind === "profile"
          ? "side profile portrait, head and shoulders, even studio lighting"
          : "full-body shot, standing, facing camera, neutral pose";
    const res = await fetch(`${env.dashscopeBase}/services/aigc/multimodal-generation/generation`, {
      method: "POST",
      headers: authHeaders(),
      body: JSON.stringify({
        model: IMAGE_MODEL,
        input: {
          messages: [
            {
              role: "user",
              content: [
                {
                  text: `Character reference sheet image. ${framing}. Character "${name}": ${appearance}. Style: ${visualStyle}. Single person, clean plain background, photorealistic detail on the face, no text or watermarks.`,
                },
              ],
            },
          ],
        },
        parameters: { size: "1728*2368", n: 1, prompt_extend: true, watermark: false },
      }),
    });
    if (!res.ok) throw new Error(`Qwen-Image failed ${res.status}: ${await res.text()}`);
    const body = await res.json();
    const url: string | undefined = body.output?.choices?.[0]?.message?.content?.find(
      (c: Record<string, unknown>) => typeof c.image === "string",
    )?.image;
    if (!url) throw new Error(`Qwen-Image returned no image: ${JSON.stringify(body).slice(0, 400)}`);
    await downloadTo(url, outPath); // signed URL expires in 24h — persist immediately
    return { localPath: outPath };
  },
};

async function pollTask(taskId: string, timeoutMs: number): Promise<Record<string, unknown>> {
  const deadline = Date.now() + timeoutMs;
  for (;;) {
    const res = await fetch(`${env.dashscopeBase}/tasks/${taskId}`, { headers: authHeaders() });
    if (!res.ok) throw new Error(`Task poll failed ${res.status}: ${await res.text()}`);
    const body = await res.json();
    const status = body.output?.task_status;
    if (status === "SUCCEEDED") return body.output;
    if (status === "FAILED" || status === "CANCELED" || status === "UNKNOWN") {
      throw new Error(`Video task ${status}: ${body.output?.code ?? ""} ${body.output?.message ?? ""}`);
    }
    if (Date.now() > deadline) throw new Error(`Video task timed out after ${timeoutMs}ms (task ${taskId})`);
    await new Promise((r) => setTimeout(r, 15_000));
  }
}

export const dashscopeVideo: VideoGenProvider = {
  async generateClip({ prompt, dialogue, referenceImageUrls, durationSec, outPath }) {
    const sources = referenceImageUrls.slice(0, 9);
    const media = await Promise.all(
      sources.map(async (u) => ({
        type: "reference_image" as const,
        url: u.startsWith("http") || u.startsWith("data:") ? u : await imageToCompactDataUrl(u),
      })),
    );
    const fullPrompt = [
      prompt,
      dialogue
        ? `A detached third-person narrator says in voiceover: "${dialogue}" No character speaks or lip-syncs this line.`
        : "No narration or dialogue in this shot.",
      // Captions are burned in later by Remotion; the raw clip must be clean.
      "Do not render any on-screen text, subtitles, or captions.",
    ]
      .filter(Boolean)
      .join(" ")
      .slice(0, 4800);
    const res = await fetch(`${env.dashscopeBase}/services/aigc/video-generation/video-synthesis`, {
      method: "POST",
      headers: authHeaders({ "X-DashScope-Async": "enable" }),
      body: JSON.stringify({
        model: VIDEO_MODEL,
        input: { prompt: fullPrompt, media },
        parameters: {
          resolution: VIDEO_RESOLUTION,
          ratio: "9:16",
          duration: Math.min(15, Math.max(3, Math.round(durationSec))),
          watermark: false,
        },
      }),
    });
    if (!res.ok) throw new Error(`HappyHorse submit failed ${res.status}: ${await res.text()}`);
    const created = await res.json();
    const taskId: string | undefined = created.output?.task_id;
    if (!taskId) throw new Error(`HappyHorse returned no task_id: ${JSON.stringify(created).slice(0, 400)}`);

    const output = await pollTask(taskId, 12 * 60_000);
    const videoUrl = output.video_url as string | undefined;
    if (!videoUrl) throw new Error("HappyHorse succeeded but returned no video_url");
    await downloadTo(videoUrl, outPath); // signed URL expires in 24h
    return { localPath: outPath, providerTaskId: taskId, videoUrl };
  },
};

const verifySchema = z.object({
  score: z.number().min(0).max(100),
  notes: z.string(),
});

export const dashscopeVerifier: VerifierProvider = {
  async verifyClip({ clipPath, clipUrl, references }) {
    const referenceBlocks = await Promise.all(
      references.flatMap((ref) =>
        ref.imageUrls.slice(0, 3).map(async (u) => ({
          type: "image_url" as const,
          image_url: {
            url: u.startsWith("http") || u.startsWith("data:") ? u : await imageToCompactDataUrl(u),
          },
        })),
      ),
    );
    // Prefer the provider's hosted URL (still valid right after generation);
    // fall back to inlining the local file.
    const videoBlock = {
      type: "video_url" as const,
      video_url: { url: clipUrl ?? (await fileToDataUrl(clipPath)) },
      fps: 2,
    };
    const characterSheet = references
      .map((r) => `- ${r.characterName}: ${r.appearance}`)
      .join("\n");

    const res = await fetch(`${env.openAiBase}/chat/completions`, {
      method: "POST",
      headers: authHeaders(),
      body: JSON.stringify({
        model: VL_MODEL,
        messages: [
          {
            role: "system",
            content: `You are a character-consistency verifier for an AI video pipeline. The reference images are the canonical character bible. Compare every person visible in the video against them and respond in JSON: {"score": number 0-100, "notes": string}. Score identity consistency only — face structure, hair, wardrobe match — not video quality. 100 = unmistakably the same person(s); below 60 = obvious identity drift. In notes, name any drift you see.`,
          },
          {
            role: "user",
            content: [
              ...referenceBlocks,
              videoBlock,
              {
                type: "text",
                text: `Character bible:\n${characterSheet}\n\nScore the video against the reference images. Respond in JSON.`,
              },
            ],
          },
        ],
        response_format: { type: "json_object" },
      }),
    });
    if (!res.ok) throw new Error(`Qwen-VL verify failed ${res.status}: ${await res.text()}`);
    const body = await res.json();
    const parsed = verifySchema.parse(JSON.parse(body.choices?.[0]?.message?.content ?? "{}"));
    return {
      score: parsed.score,
      passed: parsed.score >= VERIFIER_PASS_THRESHOLD,
      notes: parsed.notes,
    };
  },
};
