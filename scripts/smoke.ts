/**
 * Real-mode smoke test: exercises all four Model Studio integrations once,
 * end to end, without the app. Spends a few cents (image) + ~$0.5 (3s video).
 *
 *   npx tsx scripts/smoke.ts            # text + image only
 *   npx tsx scripts/smoke.ts --video    # also HappyHorse r2v + Qwen-VL verify
 */
import "dotenv/config";
import {
  dashscopeImage,
  dashscopeText,
  dashscopeVerifier,
  dashscopeVideo,
} from "@/lib/providers/dashscope";
import { mediaPath } from "@/lib/media";

async function main() {
  const withVideo = process.argv.includes("--video");

  console.log("1/4 Qwen text: planning a 2-episode series…");
  const plan = await dashscopeText.planSeries(
    "A lighthouse keeper receives radio messages from a ship that sank forty years ago.",
    2,
  );
  console.log(`    ✓ "${plan.title}" — ${plan.characters.length} characters, ${plan.episodes.length} episodes`);
  console.log(`    hook[0]: ${plan.episodes[0].hook}`);

  console.log("2/4 Qwen-Image: generating a character portrait…");
  const portraitPath = await mediaPath("smoke", "portrait.png");
  await dashscopeImage.generateCharacterImage({
    name: plan.characters[0].name,
    appearance: plan.characters[0].appearance,
    visualStyle: plan.visualStyle,
    kind: "portrait",
    outPath: portraitPath,
  });
  console.log(`    ✓ saved ${portraitPath}`);

  if (!withVideo) {
    console.log("3/4 + 4/4 skipped (pass --video to test HappyHorse + Qwen-VL, ~$0.5)");
    return;
  }

  console.log("3/4 HappyHorse r2v: 3s subject-to-video (1-5 min)…");
  const clipPath = await mediaPath("smoke", "clip.mp4");
  const clip = await dashscopeVideo.generateClip({
    prompt: `Vertical 9:16 cinematic shot. ${plan.characters[0].name} is the person shown in [Image 1] (${plan.characters[0].appearance}). They stand at a rain-streaked lighthouse window at night, lit by a rotating beam. Camera: slow push-in. Style: ${plan.visualStyle}.`,
    dialogue: "Who is this? How do you know my name?",
    referenceImageUrls: [portraitPath],
    durationSec: 3,
    outPath: clipPath,
  });
  console.log(`    ✓ task ${clip.providerTaskId} → ${clipPath}`);

  console.log("4/4 Qwen-VL: verifying the clip against the portrait…");
  const verdict = await dashscopeVerifier.verifyClip({
    clipPath,
    clipUrl: clip.videoUrl,
    references: [
      {
        characterName: plan.characters[0].name,
        appearance: plan.characters[0].appearance,
        imageUrls: [portraitPath],
      },
    ],
  });
  console.log(`    ✓ verifier: ${verdict.score}/100 (${verdict.passed ? "PASS" : "DRIFT"}) — ${verdict.notes}`);
}

main().catch((e) => {
  console.error("SMOKE FAILED:", e.message ?? e);
  process.exit(1);
});
