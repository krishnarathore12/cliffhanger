import fs from "node:fs/promises";
import type {
  ImageGenProvider,
  SeriesPlan,
  TextGenProvider,
  VerifierProvider,
  VideoGenProvider,
} from "./types";

/** Deterministic tiny hash so mock behavior is stable across runs. */
function hash(s: string): number {
  let h = 0;
  for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) >>> 0;
  return h;
}

const CHARACTER_POOL = [
  { name: "Mara Voss", role: "protagonist", voice: "clipped, urgent" },
  { name: "Elias Trent", role: "confidant with a secret", voice: "slow, deliberate" },
  { name: "Detective Ines Kal", role: "antagonist", voice: "dry, probing" },
];

export const mockText: TextGenProvider = {
  async planSeries(premise, episodeCount): Promise<SeriesPlan> {
    const seed = hash(premise);
    const short = premise.length > 60 ? premise.slice(0, 57) + "…" : premise;
    return {
      title: `The ${["Vanishing", "Inheritance", "Signal", "Witness"][seed % 4]}`,
      logline: `A serialized micro-drama: ${short}`,
      visualStyle:
        "moody cinematic realism, teal-and-amber grade, shallow depth of field, 35mm handheld",
      characters: CHARACTER_POOL.slice(0, 2 + (seed % 2)).map((c, i) => ({
        ...c,
        appearance: `${["mid-30s woman, sharp jawline, black bob haircut, olive trench coat", "late-40s man, salt-and-pepper beard, wire-frame glasses, brown corduroy jacket", "early-40s woman, silver-streaked braid, long grey wool coat, stern brow"][i]}`,
      })),
      episodes: Array.from({ length: episodeCount }, (_, i) => ({
        title: episodeCount === 1 ? "The Whole Truth" : `Part ${i + 1}: ${["The Door", "The Letter", "The Lie", "The Return", "The Fall", "The Truth"][i % 6]}`,
        hook: [
          "She was never supposed to open that door",
          "The letter was addressed to someone dead",
          "He lied about where he was that night",
          "She came back — but not alone",
          "The photo proved everything wrong",
          "The truth was worse than the lie",
        ][i % 6],
        cliffhanger: episodeCount === 1
          ? "By sunrise, the secret finally has nowhere left to hide."
          : [
              "And then the lights went out.",
              "The handwriting was her own.",
              "The alibi belonged to the detective.",
              "Someone else had a key.",
              "The negative showed a fourth person.",
              "But the body was never found.",
            ][i % 6],
        synopsis: `Episode ${i + 1} escalates the mystery of: ${short}`,
      })),
    };
  },

  async scriptEpisode(input) {
    const names = input.characters.map((c) => c.name);
    const beats = [
      { scene: `Cold open: ${input.episode.hook.toLowerCase()}. Rain-streaked window, city lights.`, dialogue: `${names[0]} steps into the moment that will fracture the case.`, camera: "slow push-in, handheld" },
      { scene: `${names[0]} reads a message, face hardening.`, dialogue: `${names[0]} understands the message was never meant to be found.`, camera: "close-up, shallow focus" },
      { scene: `${names[1] ?? names[0]} in a dim doorway, half in shadow.`, dialogue: `${names[1] ?? names[0]} carries the look of someone already hiding the truth.`, camera: "over-the-shoulder, low angle" },
      { scene: `Two figures argue across a kitchen table, one slams a folder down.`, dialogue: "The photograph turns suspicion into proof.", camera: "static wide, symmetrical" },
      { scene: `${names[0]} alone, turning toward an unseen sound.`, dialogue: null, camera: "whip pan, then hold" },
      { scene: `Final beat: ${input.episode.cliffhanger.toLowerCase()}`, dialogue: "By then, the truth has already moved one step ahead.", camera: "slow zoom to black" },
    ];
    return beats.map((b, i) => ({
      ...b,
      characterNames: [names[i % names.length]],
      durationSec: 4 + (i % 2),
    }));
  },
};

function portraitSvg(name: string, appearance: string, kind: string): string {
  const seed = hash(name + kind);
  const hue = seed % 360;
  const initials = name
    .split(/\s+/)
    .map((w) => w[0])
    .slice(0, 2)
    .join("")
    .toUpperCase();
  return `<svg xmlns="http://www.w3.org/2000/svg" width="864" height="1184" viewBox="0 0 864 1184">
  <defs>
    <linearGradient id="bg" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0" stop-color="hsl(${hue},40%,18%)"/>
      <stop offset="1" stop-color="hsl(${(hue + 50) % 360},45%,30%)"/>
    </linearGradient>
  </defs>
  <rect width="864" height="1184" fill="url(#bg)"/>
  <circle cx="432" cy="430" r="210" fill="hsl(${hue},30%,72%)"/>
  <rect x="200" y="640" width="464" height="420" rx="140" fill="hsl(${hue},30%,62%)"/>
  <text x="432" y="470" font-family="Helvetica, Arial" font-size="150" font-weight="700" fill="hsl(${hue},45%,22%)" text-anchor="middle">${initials}</text>
  <text x="432" y="1105" font-family="Helvetica, Arial" font-size="44" fill="rgba(255,255,255,0.9)" text-anchor="middle">${name} · ${kind}</text>
  <text x="432" y="1150" font-family="Helvetica, Arial" font-size="26" fill="rgba(255,255,255,0.55)" text-anchor="middle">${appearance.slice(0, 60)}</text>
</svg>`;
}

export const mockImage: ImageGenProvider = {
  async generateCharacterImage({ name, appearance, kind, outPath }) {
    const svgPath = outPath.replace(/\.[a-z]+$/i, ".svg");
    await fs.writeFile(svgPath, portraitSvg(name, appearance, kind), "utf8");
    return { localPath: svgPath };
  },
};

export const mockVideo: VideoGenProvider = {
  async generateClip({ prompt, dialogue, durationSec, outPath }) {
    // Reuse the Remotion "Slate" composition so mock clips are real MP4s and
    // the rest of the pipeline (verify, assemble, preview) runs unchanged.
    const { renderSlate } = await import("@/lib/remotion/render");
    const seed = hash(prompt);
    await renderSlate(
      {
        scene: prompt.slice(0, 160),
        dialogue,
        shotIndex: seed % 8,
        hue: seed % 360,
      },
      durationSec,
      outPath,
    );
    return { localPath: outPath, providerTaskId: `mock-${seed}`, videoUrl: null };
  },
};

export const mockVerifier: VerifierProvider = {
  async verifyClip({ clipPath }) {
    const seed = hash(clipPath);
    // Reject ~1 in 4 first attempts so the drift-regeneration loop is visible.
    const isRetry = /attempt-([2-9])/.test(clipPath);
    const drifted = !isRetry && seed % 4 === 0;
    const score = drifted ? 62 + (seed % 10) : 86 + (seed % 12);
    return {
      score,
      passed: !drifted,
      notes: drifted
        ? "Mock verifier: simulated identity drift — jawline and hair color deviate from the character bible."
        : "Mock verifier: subject matches the character bible references.",
    };
  },
};
