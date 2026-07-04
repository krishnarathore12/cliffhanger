import { providerName } from "@/lib/env";
import { dashscopeImage, dashscopeText, dashscopeVerifier, dashscopeVideo } from "./dashscope";
import { geminiImage, geminiText, geminiVerifier, geminiVideo } from "./gemini";
import { mockImage, mockText, mockVerifier, mockVideo } from "./mock";
import type { Providers } from "./types";

export function getProviders(): Providers {
  const name = providerName();
  if (name === "mock") {
    return { name, text: mockText, image: mockImage, video: mockVideo, verifier: mockVerifier };
  }
  if (name === "gemini") {
    return { name, text: geminiText, image: geminiImage, video: geminiVideo, verifier: geminiVerifier };
  }
  return {
    name,
    text: dashscopeText,
    image: dashscopeImage,
    video: dashscopeVideo,
    verifier: dashscopeVerifier,
  };
}

export * from "./types";
