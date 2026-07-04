import fs from "node:fs/promises";
import { z } from "zod";
import { env } from "@/lib/env";
import { imageToCompactDataUrl } from "@/lib/media";
import type {
  ImageGenProvider,
  ShotPlan,
  TextGenProvider,
  VerifierProvider,
  VideoGenProvider,
} from "./types";

const BASE = "https://generativelanguage.googleapis.com/v1beta";
const TEXT_MODEL = process.env.GEMINI_TEXT_MODEL ?? "gemini-3.5-flash";
const IMAGE_MODEL = process.env.GEMINI_IMAGE_MODEL ?? "gemini-3.1-flash-image";
const VIDEO_MODEL = process.env.VEO_MODEL ?? "veo-3.1-fast-generate-preview";
const VL_MODEL = process.env.GEMINI_VL_MODEL ?? "gemini-3.5-flash";
const VERIFIER_PASS_THRESHOLD = Number(process.env.VERIFIER_PASS_THRESHOLD ?? 80);

function headers() {
  return { "Content-Type": "application/json", "x-goog-api-key": env.geminiKey };
}

async function gemini(path: string, body: unknown): Promise<Record<string, any>> {
  const res = await fetch(`${BASE}/${path}`, {
    method: "POST",
    headers: headers(),
    body: JSON.stringify(body),
  });
  if (!res.ok) throw new Error(`Gemini ${path} failed ${res.status}: ${await res.text()}`);
  return res.json();
}

/** Local image file -> Gemini inlineData part (compact JPEG). */
async function imagePart(localPath: string) {
  const dataUrl = await imageToCompactDataUrl(localPath);
  return { inlineData: { mimeType: "image/jpeg", data: dataUrl.split(",")[1] } };
}

async function chatJson<T>(schema: z.ZodType<T>, system: string, user: string): Promise<T> {
  const body = await gemini(`models/${TEXT_MODEL}:generateContent`, {
    systemInstruction: { parts: [{ text: system }] },
    contents: [{ role: "user", parts: [{ text: user }] }],
    generationConfig: { responseMimeType: "application/json" },
  });
  const raw = body.candidates?.[0]?.content?.parts?.find((p: any) => p.text)?.text;
  if (typeof raw !== "string") throw new Error(`Gemini returned no text: ${JSON.stringify(body).slice(0, 300)}`);
  return schema.parse(JSON.parse(raw));
}

/* ---- text: same contracts as the DashScope provider ---- */

const seriesPlanSchema = z.object({
  title: z.string(),
  logline: z.string(),
  visualStyle: z.string(),
  characters: z
    .array(z.object({ name: z.string(), role: z.string(), appearance: z.string(), voice: z.string() }))
    .min(1)
    .max(4),
  episodes: z.array(
    z.object({ title: z.string(), hook: z.string(), cliffhanger: z.string(), synopsis: z.string() }),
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

export const geminiText: TextGenProvider = {
  async planSeries(premise, episodeCount) {
    const formatRule =
      episodeCount === 1
        ? `Make this a single exhaustive short: exactly 1 self-contained episode with a complete beginning, escalation, reveal, and ending. The "cliffhanger" field is the final closing-card payoff/resolution, not a tease for another episode.`
        : `Every episode must end unresolved. Keep visual, third-person narrated drama that works in 30-60 seconds.`;
    const episodeFieldRule =
      episodeCount === 1
        ? `exactly 1 episode; its "hook" is a first-3-seconds on-screen line and its "cliffhanger" is the final closing-card payoff/resolution`
        : `exactly ${episodeCount}; each "hook" is a first-3-seconds on-screen line; each "cliffhanger" ends mid-tension and teases the next`;
    return chatJson(
      seriesPlanSchema,
      `You are a showrunner for serialized short-form vertical video (TikTok/Shorts/Reels).
Expand the user's premise into a series plan as JSON:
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
      `You write hook-first shot lists for narrated serialized vertical shorts. Respond as JSON:
{"shots": [{"scene", "dialogue", "camera", "characterNames", "durationSec"}]}.
Rules: ${input.episodeCount === 1 ? "7-9" : "5-7"} shots; shot 1 opens mid-action and visualizes the hook; "scene" is a vivid single-shot visual description; "dialogue" is actually narrator voiceover text, not character dialogue. Write it in third person only, like an omniscient narrator describing what the character realizes, fears, or discovers. Do not write quoted speech, first person, direct address, or lines that characters say to each other. Use null only for a fully silent visual beat; otherwise provide one short narration sentence. "camera" is a concrete direction; "characterNames" lists which recurring characters appear (exact names); "durationSec" is 4, 6, or 8 (the video model's allowed lengths). ${storyShape}`,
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

/* ---- image: character bible reference sheets ---- */

export const geminiImage: ImageGenProvider = {
  async generateCharacterImage({ name, appearance, visualStyle, kind, outPath }) {
    const framing =
      kind === "portrait"
        ? "head-and-shoulders portrait, facing camera, neutral expression, even studio lighting"
        : kind === "profile"
          ? "side profile portrait, head and shoulders, even studio lighting"
          : "full-body shot, standing, facing camera, neutral pose";
    const body = await gemini(`models/${IMAGE_MODEL}:generateContent`, {
      contents: [
        {
          role: "user",
          parts: [
            {
              text: `Character reference sheet image. ${framing}. Character "${name}": ${appearance}. Style: ${visualStyle}. Single person, clean plain background, photorealistic detail on the face, no text or watermarks.`,
            },
          ],
        },
      ],
      generationConfig: {
        responseModalities: ["IMAGE"],
        imageConfig: { aspectRatio: "3:4" },
      },
    });
    const part = body.candidates?.[0]?.content?.parts?.find((p: any) => p.inlineData?.data);
    if (!part) throw new Error(`Gemini image returned no inlineData: ${JSON.stringify(body).slice(0, 300)}`);
    await fs.writeFile(outPath, Buffer.from(part.inlineData.data, "base64"));
    return { localPath: outPath };
  },
};

/* ---- video: Veo with reference images (subject-to-video) ---- */

/**
 * Veo's requests-per-minute quota is small; concurrent worker jobs must not
 * burst-submit. Serialize submissions with a minimum gap (polling can overlap).
 */
const VEO_SUBMIT_GAP_MS = Number(process.env.VEO_SUBMIT_GAP_MS ?? 25_000);
let submitGate: Promise<unknown> = Promise.resolve();
function throttledSubmit<T>(fn: () => Promise<T>): Promise<T> {
  const run = submitGate.then(fn);
  submitGate = run.catch(() => {}).then(() => new Promise((r) => setTimeout(r, VEO_SUBMIT_GAP_MS)));
  return run;
}

/** Veo accepts only 4, 6, or 8 second clips. */
function veoDuration(sec: number): number {
  if (sec <= 5) return 4;
  if (sec <= 7) return 6;
  return 8;
}

async function pollOperation(name: string, timeoutMs: number): Promise<Record<string, any>> {
  const deadline = Date.now() + timeoutMs;
  for (;;) {
    const res = await fetch(`${BASE}/${name}`, { headers: headers() });
    if (!res.ok) throw new Error(`Veo poll failed ${res.status}: ${await res.text()}`);
    const op = await res.json();
    if (op.error) throw new Error(`Veo operation error: ${JSON.stringify(op.error)}`);
    if (op.done) return op;
    if (Date.now() > deadline) throw new Error(`Veo operation timed out after ${timeoutMs}ms (${name})`);
    await new Promise((r) => setTimeout(r, 10_000));
  }
}

export const geminiVideo: VideoGenProvider = {
  async generateClip({ prompt, dialogue, referenceImageUrls, durationSec, outPath }) {
    const b64 = async (p: string) => (await imageToCompactDataUrl(p)).split(",")[1];

    const instance: Record<string, unknown> = {};
    const referenceImages = await Promise.all(
      referenceImageUrls.slice(0, 3).map(async (p) => ({
        // Veo wants bytesBase64Encoded here, not the generateContent inlineData shape.
        image: { bytesBase64Encoded: await b64(p), mimeType: "image/jpeg" },
        referenceType: "asset",
      })),
    );
    if (referenceImages.length) instance.referenceImages = referenceImages;

    const fullPrompt = [
      prompt,
      dialogue
        ? `A detached third-person narrator says in voiceover: "${dialogue}" No character speaks or lip-syncs this line.`
        : "No narration or dialogue in this shot; ambient sound only.",
      // Captions are burned in later by Remotion; the raw clip must be clean.
      "Do not render any on-screen text, subtitles, or captions.",
      // Reduces spurious RAI "real people's likenesses" rejections.
      "Everyone shown is an original fictional character created for this story — not a real person or celebrity.",
    ]
      .filter(Boolean)
      .join(" ");
    instance.prompt = fullPrompt;

    const created = await throttledSubmit(() =>
      gemini(`models/${VIDEO_MODEL}:predictLongRunning`, {
        instances: [instance],
        // No personGeneration: the API currently rejects explicit values here.
        // (negativePrompt is also rejected — text avoidance lives in the prompt.)
        parameters: {
          aspectRatio: "9:16",
          resolution: "720p",
          // referenceImages require 8s.
          durationSeconds: instance.referenceImages ? 8 : veoDuration(durationSec),
        },
      }),
    );
    const opName: string | undefined = created.name;
    if (!opName) throw new Error(`Veo returned no operation name: ${JSON.stringify(created).slice(0, 300)}`);

    const op = await pollOperation(opName, 12 * 60_000);
    const uri: string | undefined =
      op.response?.generateVideoResponse?.generatedSamples?.[0]?.video?.uri ??
      op.response?.generatedVideos?.[0]?.video?.uri;
    if (!uri) throw new Error(`Veo succeeded but returned no video uri: ${JSON.stringify(op.response ?? {}).slice(0, 400)}`);

    const dl = await fetch(uri, { headers: { "x-goog-api-key": env.geminiKey } });
    if (!dl.ok) throw new Error(`Veo video download failed ${dl.status}`);
    await fs.writeFile(outPath, Buffer.from(await dl.arrayBuffer()));
    return { localPath: outPath, providerTaskId: opName, videoUrl: null };
  },
};

/* ---- verifier: Gemini video understanding vs the character bible ---- */

const verifySchema = z.object({ score: z.number().min(0).max(100), notes: z.string() });

export const geminiVerifier: VerifierProvider = {
  async verifyClip({ clipPath, references }) {
    const refParts = (
      await Promise.all(
        references.flatMap((ref) => ref.imageUrls.slice(0, 2).map((p) => imagePart(p))),
      )
    ).flat();
    const video = await fs.readFile(clipPath);
    if (video.byteLength > 18 * 1024 * 1024) {
      throw new Error("Clip too large to inline for verification (>18MB)");
    }
    const characterSheet = references.map((r) => `- ${r.characterName}: ${r.appearance}`).join("\n");

    const body = await gemini(`models/${VL_MODEL}:generateContent`, {
      systemInstruction: {
        parts: [
          {
            text: `You are a character-consistency verifier for an AI video pipeline. The reference images are the canonical character bible. Compare every person visible in the video against them and respond as JSON: {"score": number 0-100, "notes": string}. Score identity consistency only — face structure, hair, wardrobe match — not video quality. 100 = unmistakably the same person(s); below 60 = obvious identity drift. In notes, name any drift you see.`,
          },
        ],
      },
      contents: [
        {
          role: "user",
          parts: [
            ...refParts,
            { inlineData: { mimeType: "video/mp4", data: video.toString("base64") } },
            { text: `Character bible:\n${characterSheet}\n\nScore the video against the reference images.` },
          ],
        },
      ],
      generationConfig: { responseMimeType: "application/json" },
    });
    const raw = body.candidates?.[0]?.content?.parts?.find((p: any) => p.text)?.text;
    const parsed = verifySchema.parse(JSON.parse(raw ?? "{}"));
    return { score: parsed.score, passed: parsed.score >= VERIFIER_PASS_THRESHOLD, notes: parsed.notes };
  },
};
