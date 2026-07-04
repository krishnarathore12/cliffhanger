/**
 * Provider seams for the four model roles in the pipeline. The real
 * implementations call Alibaba Cloud Model Studio; the mock implementations
 * keep the whole system runnable with zero API spend.
 */

export interface ShotPlan {
  scene: string;
  dialogue: string | null;
  camera: string;
  characterNames: string[];
  durationSec: number;
}

export interface EpisodeOutline {
  title: string;
  hook: string;
  cliffhanger: string;
  synopsis: string;
}

export interface SeriesPlan {
  title: string;
  logline: string;
  visualStyle: string;
  characters: {
    name: string;
    role: string;
    appearance: string;
    voice: string;
  }[];
  episodes: EpisodeOutline[];
}

export interface TextGenProvider {
  /** Expand a premise into a full series plan (characters + episode outlines). */
  planSeries(premise: string, episodeCount: number): Promise<SeriesPlan>;
  /** Expand one episode outline into a hook-first structured shot list. */
  scriptEpisode(input: {
    seriesTitle: string;
    logline: string;
    visualStyle: string;
    episode: EpisodeOutline;
    episodeIndex: number;
    characters: { name: string; appearance: string; voice: string }[];
    shotCount: number;
  }): Promise<ShotPlan[]>;
}

export interface ImageGenProvider {
  /** Generate one character reference image; returns a local file path. */
  generateCharacterImage(input: {
    name: string;
    appearance: string;
    visualStyle: string;
    kind: "portrait" | "profile" | "full-body";
    outPath: string;
  }): Promise<{ localPath: string }>;
}

export interface VideoGenProvider {
  /**
   * Subject-to-video: generate a lip-synced clip preserving the identity in
   * the reference images. Resolves when the async task finishes.
   */
  generateClip(input: {
    prompt: string;
    dialogue: string | null;
    referenceImageUrls: string[];
    /** Last frame of the previous shot's approved clip, for scene continuity. */
    continuityFramePath?: string | null;
    durationSec: number;
    outPath: string;
  }): Promise<{ localPath: string; providerTaskId: string | null; videoUrl: string | null }>;
}

export interface VerifierProvider {
  /** Score a generated clip against the character bible references (0-100). */
  verifyClip(input: {
    clipPath: string;
    clipUrl: string | null;
    references: { characterName: string; appearance: string; imageUrls: string[] }[];
  }): Promise<{ score: number; passed: boolean; notes: string }>;
}

export interface Providers {
  text: TextGenProvider;
  image: ImageGenProvider;
  video: VideoGenProvider;
  verifier: VerifierProvider;
  name: "dashscope" | "gemini" | "mock";
}
