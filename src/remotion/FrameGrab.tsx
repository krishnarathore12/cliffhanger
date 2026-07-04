import React from "react";
import { AbsoluteFill, OffthreadVideo } from "remotion";
import { FPS } from "./platforms";

export interface FrameGrabProps {
  src: string;
  /** Timestamp (seconds) of the frame to show. */
  timeSec: number;
  [key: string]: unknown;
}

/**
 * Single-frame composition used with renderStill to extract a frame from a
 * clip — e.g. the last frame of the previous shot for continuity chaining.
 */
export const FrameGrab: React.FC<FrameGrabProps> = ({ src, timeSec }) => (
  <AbsoluteFill style={{ background: "black" }}>
    <OffthreadVideo
      src={src}
      muted
      trimBefore={Math.max(0, Math.round(timeSec * FPS))}
      style={{ width: "100%", height: "100%", objectFit: "cover" }}
    />
  </AbsoluteFill>
);
