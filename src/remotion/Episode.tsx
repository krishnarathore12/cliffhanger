import React from "react";
import {
  AbsoluteFill,
  OffthreadVideo,
  Sequence,
  interpolate,
  spring,
  useCurrentFrame,
  useVideoConfig,
} from "remotion";
import {
  CLIFFHANGER_CARD_SEC,
  EpisodeProps,
  FPS,
  PLATFORMS,
} from "./platforms";
import { Slate } from "./Slate";

const AiDisclosure: React.FC<{ top: number; left: number }> = ({ top, left }) => (
  <div
    style={{
      position: "absolute",
      top,
      left,
      padding: "10px 22px",
      borderRadius: 999,
      background: "rgba(0,0,0,0.55)",
      color: "rgba(255,255,255,0.92)",
      fontSize: 26,
      letterSpacing: 2,
      textTransform: "uppercase",
      fontWeight: 600,
      backdropFilter: "blur(4px)",
    }}
  >
    AI-generated
  </div>
);

const Caption: React.FC<{
  text: string;
  bottom: number;
  left: number;
  right: number;
}> = ({ text, bottom, left, right }) => {
  const frame = useCurrentFrame();
  const pop = spring({ frame, fps: FPS, config: { damping: 200, stiffness: 160 } });
  return (
    <div
      style={{
        position: "absolute",
        bottom,
        left,
        right,
        display: "flex",
        justifyContent: "center",
        transform: `translateY(${(1 - pop) * 30}px)`,
        opacity: pop,
      }}
    >
      <div
        style={{
          maxWidth: "100%",
          textAlign: "center",
          fontSize: 48,
          fontWeight: 800,
          lineHeight: 1.25,
          color: "white",
          textShadow: "0 3px 14px rgba(0,0,0,0.9), 0 0 4px rgba(0,0,0,0.9)",
          padding: "8px 18px",
        }}
      >
        {text}
      </div>
    </div>
  );
};

const HookOverlay: React.FC<{ hook: string; top: number; left: number; right: number }> = ({
  hook,
  top,
  left,
  right,
}) => {
  const frame = useCurrentFrame();
  const enter = spring({ frame, fps: FPS, config: { damping: 14, stiffness: 120 } });
  const exit = interpolate(frame, [FPS * 2.2, FPS * 2.8], [1, 0], {
    extrapolateLeft: "clamp",
    extrapolateRight: "clamp",
  });
  return (
    <div
      style={{
        position: "absolute",
        top,
        left,
        right,
        opacity: Math.min(enter, exit),
        transform: `scale(${0.9 + enter * 0.1})`,
        textAlign: "center",
        fontSize: 64,
        fontWeight: 900,
        color: "#FFE14D",
        textShadow: "0 4px 18px rgba(0,0,0,0.95)",
        lineHeight: 1.15,
        textTransform: "uppercase",
      }}
    >
      {hook}
    </div>
  );
};

const CliffhangerCard: React.FC<{
  cliffhanger: string;
  nextPart: number;
  isFinalEpisode: boolean;
  seriesTitle: string;
}> = ({ cliffhanger, nextPart, isFinalEpisode, seriesTitle }) => {
  const frame = useCurrentFrame();
  const enter = spring({ frame, fps: FPS, config: { damping: 16, stiffness: 90 } });
  const pulse = 1 + Math.sin(frame / 6) * 0.02;
  return (
    <AbsoluteFill
      style={{
        background: "radial-gradient(120% 120% at 50% 0%, #1a1230 0%, #05030c 70%)",
        justifyContent: "center",
        alignItems: "center",
        fontFamily: "Avenir Next, Helvetica Neue, Arial, sans-serif",
        padding: 100,
      }}
    >
      <div style={{ opacity: enter, transform: `translateY(${(1 - enter) * 60}px)`, textAlign: "center" }}>
        <div style={{ fontSize: 30, letterSpacing: 8, textTransform: "uppercase", color: "rgba(255,255,255,0.5)" }}>
          {seriesTitle}
        </div>
        <div
          style={{
            marginTop: 40,
            fontSize: 66,
            fontWeight: 800,
            color: "white",
            lineHeight: 1.2,
          }}
        >
          {cliffhanger}
        </div>
        <div
          style={{
            marginTop: 80,
            display: "inline-block",
            transform: `scale(${pulse})`,
            background: "#FFE14D",
            color: "#141024",
            fontSize: 44,
            fontWeight: 900,
            padding: "26px 60px",
            borderRadius: 999,
            textTransform: "uppercase",
            letterSpacing: 2,
          }}
        >
          {isFinalEpisode ? "The End" : `Follow for Part ${nextPart}`}
        </div>
      </div>
    </AbsoluteFill>
  );
};

/**
 * Deterministic assembly of verified clips into one platform-formatted
 * episode: 9:16, burned-in captions inside the platform's safe zone, an
 * AI-disclosure label, and the closing cliffhanger card.
 */
export const Episode: React.FC<EpisodeProps> = ({
  platform,
  seriesTitle,
  episodeIndex,
  episodeCount,
  hook,
  cliffhanger,
  shots,
}) => {
  const spec = PLATFORMS[platform];
  const { safe } = spec;
  useVideoConfig();

  let cursor = 0;
  const shotSequences = shots.map((shot, i) => {
    const from = cursor;
    const frames = Math.round(shot.durationSec * FPS);
    cursor += frames;
    return { shot, from, frames, index: i };
  });
  const cardFrom = cursor;

  // When the opening shot's narration IS the hook, the hook overlay already
  // carries it — a caption would render the same line twice.
  const normalize = (s: string) => s.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim();
  const narrationDuplicatesHook = (dialogue: string) =>
    Boolean(hook) && normalize(dialogue) === normalize(hook);

  return (
    <AbsoluteFill style={{ background: "black", fontFamily: "Avenir Next, Helvetica Neue, Arial, sans-serif" }}>
      {shotSequences.map(({ shot, from, frames, index }) => (
        <Sequence key={index} from={from} durationInFrames={frames} name={`Shot ${index + 1}`}>
          {shot.src ? (
            <OffthreadVideo src={shot.src} style={{ width: "100%", height: "100%", objectFit: "cover" }} />
          ) : (
            <Slate scene={shot.scene} dialogue={shot.dialogue} shotIndex={index} hue={(index * 47 + 210) % 360} />
          )}
          {shot.dialogue && !(index === 0 && narrationDuplicatesHook(shot.dialogue)) ? (
            <Caption
              text={shot.dialogue}
              bottom={safe.bottom + spec.captionLift}
              left={safe.left}
              right={safe.right}
            />
          ) : null}
          {index === 0 && hook ? (
            <HookOverlay hook={hook} top={safe.top + 120} left={safe.left + 30} right={safe.right + 30} />
          ) : null}
        </Sequence>
      ))}
      <Sequence from={cardFrom} durationInFrames={Math.round(CLIFFHANGER_CARD_SEC * FPS)} name="Cliffhanger">
        <CliffhangerCard
          cliffhanger={cliffhanger}
          nextPart={episodeIndex + 1}
          isFinalEpisode={episodeIndex >= episodeCount}
          seriesTitle={seriesTitle}
        />
      </Sequence>
      <AiDisclosure top={safe.top} left={safe.left} />
    </AbsoluteFill>
  );
};
