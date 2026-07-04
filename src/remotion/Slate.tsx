import React from "react";
import {
  AbsoluteFill,
  interpolate,
  useCurrentFrame,
  useVideoConfig,
} from "remotion";

export interface SlateProps {
  scene: string;
  dialogue: string | null;
  shotIndex: number;
  hue: number;
  [key: string]: unknown;
}

/**
 * Stand-in clip used in mock mode: a film-slate style card that carries the
 * shot's scene and narration so the assembled episode still reads as a story.
 */
export const Slate: React.FC<SlateProps> = ({ scene, dialogue, shotIndex, hue }) => {
  const frame = useCurrentFrame();
  const { durationInFrames } = useVideoConfig();

  const drift = interpolate(frame, [0, durationInFrames], [0, -40]);
  const fadeIn = interpolate(frame, [0, 12], [0, 1], { extrapolateRight: "clamp" });

  return (
    <AbsoluteFill
      style={{
        background: `linear-gradient(160deg, hsl(${hue} 45% 12%) 0%, hsl(${(hue + 40) % 360} 55% 22%) 100%)`,
        fontFamily: "Avenir Next, Helvetica Neue, Arial, sans-serif",
        color: "white",
        padding: 90,
        justifyContent: "center",
      }}
    >
      <div style={{ opacity: fadeIn, transform: `translateY(${drift}px)` }}>
        <div
          style={{
            fontSize: 34,
            letterSpacing: 10,
            textTransform: "uppercase",
            opacity: 0.55,
            marginBottom: 36,
          }}
        >
          Shot {String(shotIndex + 1).padStart(2, "0")} · Preview slate
        </div>
        <div style={{ fontSize: 58, fontWeight: 700, lineHeight: 1.25 }}>{scene}</div>
        {dialogue ? (
          <div
            style={{
              marginTop: 60,
              fontSize: 46,
              fontStyle: "italic",
              opacity: 0.85,
              lineHeight: 1.35,
            }}
          >
            “{dialogue}”
          </div>
        ) : null}
      </div>
    </AbsoluteFill>
  );
};
