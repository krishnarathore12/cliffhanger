import fs from "node:fs/promises";
import path from "node:path";
import { env } from "./env";

/** Resolve a path under MEDIA_DIR, creating parent directories. */
export async function mediaPath(...segments: string[]): Promise<string> {
  const p = path.join(env.mediaDir, ...segments);
  await fs.mkdir(path.dirname(p), { recursive: true });
  return p;
}

/** Public URL through which the app serves a MEDIA_DIR file. */
export function mediaUrl(localPath: string): string {
  const rel = path.relative(env.mediaDir, localPath);
  return `/api/media/${rel.split(path.sep).map(encodeURIComponent).join("/")}`;
}

/** Absolute URL (for handing local media to external APIs or Remotion). */
export function absoluteMediaUrl(localPath: string): string {
  return new URL(mediaUrl(localPath), env.appUrl).toString();
}

export async function downloadTo(url: string, outPath: string): Promise<string> {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`Download failed ${res.status}: ${url}`);
  await fs.mkdir(path.dirname(outPath), { recursive: true });
  const buf = Buffer.from(await res.arrayBuffer());
  await fs.writeFile(outPath, buf);
  return outPath;
}

/**
 * Reference images inlined as Base64 must stay well under the API request
 * cap (HappyHorse rejects multi-MB bodies with 413). Downscale to a bounded
 * edge and re-encode as JPEG — identity survives, megabytes don't.
 */
export async function imageToCompactDataUrl(
  localPath: string,
  maxEdge = 1024,
): Promise<string> {
  const { default: sharp } = await import("sharp");
  const buf = await sharp(localPath)
    .resize(maxEdge, maxEdge, { fit: "inside", withoutEnlargement: true })
    .jpeg({ quality: 85 })
    .toBuffer();
  return `data:image/jpeg;base64,${buf.toString("base64")}`;
}

export async function fileToDataUrl(localPath: string): Promise<string> {
  const buf = await fs.readFile(localPath);
  const ext = path.extname(localPath).slice(1).toLowerCase();
  const mime =
    ext === "jpg" || ext === "jpeg"
      ? "image/jpeg"
      : ext === "png"
        ? "image/png"
        : ext === "webp"
          ? "image/webp"
          : ext === "mp4"
            ? "video/mp4"
            : "application/octet-stream";
  return `data:${mime};base64,${buf.toString("base64")}`;
}
