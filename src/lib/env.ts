import path from "node:path";

export const env = {
  get apiKey() {
    return process.env.ALIBABA_API_KEY ?? "";
  },
  /** OpenAI-compatible base, e.g. https://{ws}.ap-southeast-1.maas.aliyuncs.com/compatible-mode/v1 */
  get openAiBase() {
    return process.env.ALIBABA_ENDPOINT ?? "";
  },
  /** DashScope-native base, e.g. https://{ws}.ap-southeast-1.maas.aliyuncs.com/api/v1 */
  get dashscopeBase() {
    const explicit = process.env.ALIBABA_DASHSCOPE_BASE;
    if (explicit) return explicit;
    // Derive from the compatible-mode URL when not set explicitly.
    return this.openAiBase.replace(/\/compatible-mode\/v1\/?$/, "/api/v1");
  },
  get geminiKey() {
    return process.env.GEMINI_API_KEY ?? "";
  },
  get mediaDir() {
    return path.resolve(process.env.MEDIA_DIR ?? "./media");
  },
  get appUrl() {
    return process.env.NEXT_PUBLIC_APP_URL ?? "http://localhost:3000";
  },
};

export type MockMode = "auto" | "always" | "never";

export function isMockMode(): boolean {
  const mode = (process.env.PIPELINE_MOCK_MODE ?? "auto") as MockMode;
  if (mode === "always") return true;
  if (mode === "never") return false;
  return !env.apiKey && !env.geminiKey;
}

export type ProviderName = "gemini" | "dashscope" | "mock";

/**
 * Which model family powers the pipeline. Explicit via MODEL_PROVIDER,
 * otherwise: Gemini when a Gemini key exists, else Alibaba, else mock.
 */
export function providerName(): ProviderName {
  if (isMockMode()) return "mock";
  const explicit = process.env.MODEL_PROVIDER as ProviderName | undefined;
  if (explicit === "gemini" || explicit === "dashscope") return explicit;
  return env.geminiKey ? "gemini" : "dashscope";
}
