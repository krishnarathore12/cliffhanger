import { isMockMode } from "@/lib/env";
import { dashscopeImage, dashscopeText, dashscopeVerifier, dashscopeVideo } from "./dashscope";
import { mockImage, mockText, mockVerifier, mockVideo } from "./mock";
import type { Providers } from "./types";

export function getProviders(): Providers {
  if (isMockMode()) {
    return { name: "mock", text: mockText, image: mockImage, video: mockVideo, verifier: mockVerifier };
  }
  return {
    name: "dashscope",
    text: dashscopeText,
    image: dashscopeImage,
    video: dashscopeVideo,
    verifier: dashscopeVerifier,
  };
}

export * from "./types";
