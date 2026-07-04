import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import { bundle } from "@remotion/bundler";
import {
  getVideoMetadata,
  renderMedia,
  renderStill,
  selectComposition,
} from "@remotion/renderer";
import { env } from "@/lib/env";
import type { EpisodeProps } from "@/remotion/platforms";
import type { SlateProps } from "@/remotion/Slate";

let bundlePromise: Promise<string> | null = null;

/** Bundle the Remotion project once per process. */
function getBundle(): Promise<string> {
  bundlePromise ??= bundle({
    entryPoint: path.resolve(process.cwd(), "src/remotion/index.ts"),
    onProgress: () => {},
  });
  return bundlePromise;
}

const MEDIA_SERVER_PORT = 4571;
let mediaServer: http.Server | null = null;

const MIME: Record<string, string> = {
  ".mp4": "video/mp4",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".webp": "image/webp",
  ".svg": "image/svg+xml",
};

/**
 * Serve MEDIA_DIR over localhost so Remotion's headless browser can read
 * generated clips without copying them into the bundle.
 */
export async function ensureMediaServer(): Promise<string> {
  if (!mediaServer) {
    mediaServer = http.createServer((req, res) => {
      const rel = decodeURIComponent((req.url ?? "/").split("?")[0]).replace(/^\/+/, "");
      const abs = path.resolve(env.mediaDir, rel);
      if (!abs.startsWith(env.mediaDir) || !fs.existsSync(abs) || !fs.statSync(abs).isFile()) {
        res.writeHead(404).end("not found");
        return;
      }
      const stat = fs.statSync(abs);
      const contentType = MIME[path.extname(abs).toLowerCase()] ?? "application/octet-stream";
      // Range support so the renderer can seek within clips.
      const range = req.headers.range;
      if (range) {
        const m = /bytes=(\d+)-(\d*)/.exec(range);
        const start = m ? parseInt(m[1], 10) : 0;
        const end = m && m[2] ? parseInt(m[2], 10) : stat.size - 1;
        res.writeHead(206, {
          "Content-Range": `bytes ${start}-${end}/${stat.size}`,
          "Accept-Ranges": "bytes",
          "Content-Length": end - start + 1,
          "Content-Type": contentType,
        });
        fs.createReadStream(abs, { start, end }).pipe(res);
      } else {
        res.writeHead(200, {
          "Content-Length": stat.size,
          "Content-Type": contentType,
          "Accept-Ranges": "bytes",
        });
        fs.createReadStream(abs).pipe(res);
      }
    });
    await new Promise<void>((resolve, reject) => {
      mediaServer!.once("error", (err: NodeJS.ErrnoException) => {
        // Another CliffHanger process already serves MEDIA_DIR on this port —
        // identical config, so just use it.
        if (err.code === "EADDRINUSE") resolve();
        else reject(err);
      });
      mediaServer!.listen(MEDIA_SERVER_PORT, "127.0.0.1", resolve);
    });
  }
  return `http://127.0.0.1:${MEDIA_SERVER_PORT}`;
}

/** Turn a MEDIA_DIR-local path into a URL the renderer can load. */
export async function rendererUrlFor(localPath: string): Promise<string> {
  const base = await ensureMediaServer();
  const rel = path.relative(env.mediaDir, path.resolve(localPath));
  return `${base}/${rel.split(path.sep).map(encodeURIComponent).join("/")}`;
}

/** Actual duration of a generated clip on disk (0 when unknown). */
export async function probeDurationSec(videoPath: string): Promise<number> {
  const meta = await getVideoMetadata(videoPath);
  return meta.durationInSeconds ?? 0;
}

/**
 * Extract the last frame of a clip as a JPEG — passed to the video model as
 * a continuity reference for the next shot.
 */
export async function extractLastFrame(videoPath: string, outPath: string): Promise<string> {
  const serveUrl = await getBundle();
  const durationSec = await probeDurationSec(videoPath);
  const src = await rendererUrlFor(videoPath);
  const composition = await selectComposition({ serveUrl, id: "FrameGrab", inputProps: { src, timeSec: 0 } });
  await renderStill({
    serveUrl,
    composition,
    output: outPath,
    imageFormat: "jpeg",
    jpegQuality: 90,
    inputProps: { src, timeSec: Math.max(0, durationSec - 0.15) },
    chromiumOptions: { gl: "angle" },
  });
  return outPath;
}

export async function renderSlate(props: SlateProps, durationSec: number, outPath: string) {
  const serveUrl = await getBundle();
  const composition = await selectComposition({
    serveUrl,
    id: "Slate",
    inputProps: props,
  });
  await renderMedia({
    serveUrl,
    composition: {
      ...composition,
      durationInFrames: Math.max(1, Math.round(durationSec * composition.fps)),
    },
    codec: "h264",
    outputLocation: outPath,
    inputProps: props,
    chromiumOptions: { gl: "angle" },
  });
  return outPath;
}

export async function renderEpisodeVariant(props: EpisodeProps, outPath: string) {
  const serveUrl = await getBundle();
  const composition = await selectComposition({
    serveUrl,
    id: "Episode",
    inputProps: props,
  });
  await renderMedia({
    serveUrl,
    composition,
    codec: "h264",
    outputLocation: outPath,
    inputProps: props,
    chromiumOptions: { gl: "angle" },
  });
  return outPath;
}
