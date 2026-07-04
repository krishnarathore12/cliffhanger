import React from "react";
import { Composition } from "remotion";
import { Episode } from "./Episode";
import { FrameGrab, FrameGrabProps } from "./FrameGrab";
import { Slate, SlateProps } from "./Slate";
import {
  EpisodeProps,
  FPS,
  VIDEO_H,
  VIDEO_W,
  episodeDurationInFrames,
} from "./platforms";

const defaultEpisodeProps: EpisodeProps = {
  platform: "tiktok",
  seriesTitle: "CliffHanger",
  episodeIndex: 1,
  episodeTitle: "Pilot",
  hook: "She was never supposed to open that door",
  cliffhanger: "And then the lights went out.",
  shots: [
    { src: null, scene: "A dim hallway, a flickering bulb", dialogue: "Hello?", durationSec: 4 },
    { src: null, scene: "A hand reaches for the handle", dialogue: null, durationSec: 3 },
  ],
};

const defaultSlateProps: SlateProps = {
  scene: "A dim hallway, a flickering bulb",
  dialogue: "Hello?",
  shotIndex: 0,
  hue: 220,
};

export const RemotionRoot: React.FC = () => {
  return (
    <>
      <Composition
        id="Episode"
        component={Episode}
        width={VIDEO_W}
        height={VIDEO_H}
        fps={FPS}
        defaultProps={defaultEpisodeProps}
        calculateMetadata={({ props }) => ({
          durationInFrames: episodeDurationInFrames(props.shots),
        })}
      />
      <Composition
        id="FrameGrab"
        component={FrameGrab}
        width={VIDEO_W}
        height={VIDEO_H}
        fps={FPS}
        durationInFrames={1}
        defaultProps={{ src: "", timeSec: 0 } satisfies FrameGrabProps}
      />
      <Composition
        id="Slate"
        component={Slate}
        width={VIDEO_W}
        height={VIDEO_H}
        fps={FPS}
        durationInFrames={5 * FPS}
        defaultProps={defaultSlateProps}
      />
    </>
  );
};
