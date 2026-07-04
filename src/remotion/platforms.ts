/**
 * Per-platform safe zones for 1080x1920 output, in pixels from each edge.
 * Keeps captions and cards clear of native UI chrome (like/share rails,
 * caption zones, progress bars).
 */
export type Platform = "tiktok" | "shorts" | "reels";

export interface PlatformSpec {
  label: string;
  /** Insets where platform UI overlays the video. */
  safe: { top: number; bottom: number; left: number; right: number };
  /** Caption baseline offset from the bottom safe edge. */
  captionLift: number;
}

export const PLATFORMS: Record<Platform, PlatformSpec> = {
  tiktok: {
    label: "TikTok",
    safe: { top: 140, bottom: 440, left: 48, right: 150 },
    captionLift: 0,
  },
  shorts: {
    label: "YouTube Shorts",
    safe: { top: 120, bottom: 220, left: 48, right: 120 },
    captionLift: 40,
  },
  reels: {
    label: "Instagram Reels",
    safe: { top: 140, bottom: 340, left: 48, right: 130 },
    captionLift: 0,
  },
};

export const VIDEO_W = 1080;
export const VIDEO_H = 1920;
export const FPS = 30;

export interface EpisodeShotProp {
  /** URL of the verified clip; null renders a stylized slate instead. */
  src: string | null;
  scene: string;
  dialogue: string | null;
  durationSec: number;
}

export interface EpisodeProps {
  platform: Platform;
  seriesTitle: string;
  episodeIndex: number;
  episodeCount: number;
  episodeTitle: string;
  hook: string;
  cliffhanger: string;
  shots: EpisodeShotProp[];
  [key: string]: unknown;
}

export const CLIFFHANGER_CARD_SEC = 3;

export function episodeDurationInFrames(shots: EpisodeShotProp[]): number {
  const clipSec = shots.reduce((acc, s) => acc + s.durationSec, 0);
  return Math.round((clipSec + CLIFFHANGER_CARD_SEC) * FPS);
}
