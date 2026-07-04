# CliffHanger

An AI showrunner: one prompt in, a serialized, platform-ready short-form video
series out — with characters that keep the same face across every episode.

## How it works

Two interchangeable model backends (`MODEL_PROVIDER=gemini | dashscope`):

| Stage    | Gemini (default when `GEMINI_API_KEY` set)               | Alibaba Model Studio              | What it does                                                              |
| -------- | -------------------------------------------------------- | --------------------------------- | ------------------------------------------------------------------------- |
| Plan     | `gemini-3.5-flash` (JSON mode)                            | `qwen3.7-plus`                    | Expands the premise into a logline, character bible text, episode arcs    |
| Cast     | `gemini-3.1-flash-image`                                  | `qwen-image-2.0`                  | Persistent reference sheets (portrait + full body) per character          |
| Script   | `gemini-3.5-flash`                                        | `qwen3.7-plus`                    | Hook-first structured shot list: scene, dialogue, camera                  |
| Shoot    | Veo `veo-3.1-fast-generate-preview` (reference images)    | HappyHorse `happyhorse-1.1-r2v`   | Subject-to-video per shot anchored to the references, native audio/dialogue |
| Verify   | `gemini-3.5-flash` (video understanding)                  | `qwen3-vl-plus`                   | Scores every clip against the character bible; drift triggers a reshoot   |
| Assemble | Remotion                                                  | Remotion                          | 3 platform cuts: 9:16, burned-in captions, safe zones, AI label, "Follow for Part N" card |

Stochastic creativity lives in the models; consistency and formatting are
enforced by the verifier loop and code.

## Stack

Next.js 16 (App Router) · shadcn/ui · Better Auth · Postgres + Drizzle ·
Remotion · Google Gemini API / Alibaba Cloud Model Studio · a Postgres-backed
job queue consumed by a Node worker (`scripts/worker.ts`).

## Local development

```bash
docker compose up -d          # Postgres on :5442
npm install
npm run db:push               # create schema
npm run dev                   # web on :3000
npm run worker                # pipeline worker (separate terminal)
```

Configure `.env`:

- `GEMINI_API_KEY` — Google AI key; makes Gemini the default provider.
- `ALIBABA_API_KEY` / `ALIBABA_ENDPOINT` — Model Studio key + workspace
  OpenAI-compatible endpoint (Singapore) for the DashScope provider.
- `MODEL_PROVIDER` — `gemini` or `dashscope` to pick explicitly.
- `PIPELINE_MOCK_MODE` — `auto` (default; mock when no keys) | `always` |
  `never`. Mock mode runs the whole pipeline with zero API spend: canned
  plans, SVG casting sheets, Remotion-rendered slate clips, simulated verifier.
- `MEDIA_DIR` — where generated media and renders are stored (default `./media`).
- Model overrides: `GEMINI_TEXT_MODEL`, `GEMINI_IMAGE_MODEL`, `VEO_MODEL`,
  `GEMINI_VL_MODEL`, `QWEN_TEXT_MODEL`, `QWEN_IMAGE_MODEL`,
  `HAPPYHORSE_MODEL`, `QWEN_VL_MODEL`, `VERIFIER_PASS_THRESHOLD`.

Useful extras: `npm run remotion:studio` opens the Remotion timeline;
`npx tsx scripts/smoke.ts [--video]` smoke-tests the DashScope APIs directly.

## Provider notes

**Gemini**: Veo is async (`:predictLongRunning` + operation polling); up to 3
reference images per generation anchor subject identity; clips are 4/6/8s
with native audio. Verification inlines the MP4 (all clips ≪ 20 MB request cap).

**Model Studio (international/Singapore)**: one workspace endpoint —
`/compatible-mode/v1` for chat, `/api/v1/...` for image/video. HappyHorse r2v
is async-only (`X-DashScope-Async: enable`), polled at `/api/v1/tasks/{id}`;
up to 9 `[Image N]` reference anchors; result URLs expire in 24h so clips are
downloaded immediately. Reference images are JPEG-compressed before base64
inlining (multi-MB bodies get 413). Account-level cap: 5 concurrent video
tasks — keep `WORKER_CONCURRENCY` ≤ 5 (default 3).

## Production

One image, two roles (web + worker):

```bash
docker build -t cliffhanger .
cp deploy/.env.prod.example deploy/.env.prod   # fill in
docker compose -f deploy/docker-compose.prod.yml --env-file deploy/.env.prod run --rm migrate
docker compose -f deploy/docker-compose.prod.yml --env-file deploy/.env.prod up -d
```

See `deploy/README.md` for the Alibaba Cloud (ACR + ECS) walkthrough.
