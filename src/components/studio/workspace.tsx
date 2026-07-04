"use client";

import { useCallback, useEffect, useRef, useState, useTransition } from "react";
import { toast } from "sonner";
import { cn } from "@/lib/utils";
import { deleteSeries, generateEpisode, retrySeries } from "@/lib/actions";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { Progress } from "@/components/ui/progress";
import { ScrollArea } from "@/components/ui/scroll-area";

/* ---------- state payload types (mirror /api/series/[id]/state) ---------- */

interface CharacterState {
  id: string;
  name: string;
  role: string | null;
  appearance: string;
  status: string;
  referenceImages: { url: string; kind: string }[];
}
interface EpisodeState {
  id: string;
  index: number;
  title: string;
  hook: string | null;
  cliffhanger: string | null;
  status: string;
  error: string | null;
}
interface ShotState {
  id: string;
  episodeId: string;
  index: number;
  scene: string;
  dialogue: string | null;
  camera: string | null;
  status: string;
  attempts: number;
  durationSec: number;
}
interface ClipState {
  id: string;
  shotId: string;
  attempt: number;
  verifierScore: number | null;
  verifierNotes: string | null;
  passed: boolean | null;
  status: string;
  mediaUrl: string | null;
}
interface RenderState {
  id: string;
  episodeId: string;
  platform: "tiktok" | "shorts" | "reels";
  status: string;
  mediaUrl: string | null;
}
interface EventState {
  id: string;
  stage: string;
  level: "info" | "warn" | "error";
  message: string;
  createdAt: string;
}
interface SeriesState {
  series: {
    id: string;
    title: string;
    premise: string;
    logline: string | null;
    visualStyle: string | null;
    status: string;
    error: string | null;
  };
  characters: CharacterState[];
  episodes: EpisodeState[];
  shots: ShotState[];
  clips: ClipState[];
  renders: RenderState[];
  events: EventState[];
}

/* ------------------------------ helpers ------------------------------ */

const PLATFORM_LABEL: Record<RenderState["platform"], string> = {
  tiktok: "TikTok",
  shorts: "Shorts",
  reels: "Reels",
};

const SHOT_TILE: Record<string, string> = {
  pending: "bg-muted",
  generating: "bg-primary/70 animate-pulse",
  verifying: "bg-[oklch(0.7_0.09_250)] animate-pulse",
  approved: "bg-[var(--verified)]",
  failed: "bg-destructive",
};

const EPISODE_STATUS_COPY: Record<string, string> = {
  planned: "On the board",
  scripting: "Writing shots",
  generating: "Shooting",
  verifying: "Checking continuity",
  assembling: "In the edit",
  ready: "Ready to post",
  failed: "Failed",
};

function isBusy(status: string) {
  return ["scripting", "generating", "verifying", "assembling"].includes(status);
}

/* ------------------------------ workspace ------------------------------ */

export function SeriesWorkspace({ seriesId }: { seriesId: string }) {
  const [state, setState] = useState<SeriesState | null>(null);
  const [, startTransition] = useTransition();
  const failedOnce = useRef(false);

  const refresh = useCallback(async () => {
    try {
      const res = await fetch(`/api/series/${seriesId}/state`, { cache: "no-store" });
      if (!res.ok) throw new Error(String(res.status));
      setState(await res.json());
      failedOnce.current = false;
    } catch {
      if (!failedOnce.current) {
        failedOnce.current = true;
      } else {
        toast.error("Lost connection to the studio. Retrying…");
      }
    }
  }, [seriesId]);

  useEffect(() => {
    refresh();
    const t = setInterval(refresh, 2500);
    return () => clearInterval(t);
  }, [refresh]);

  if (!state) {
    return (
      <main className="mx-auto w-full max-w-6xl flex-1 px-6 py-12">
        <p className="font-mono text-sm text-muted-foreground">Loading the production…</p>
      </main>
    );
  }

  const { series } = state;

  return (
    <main className="mx-auto w-full max-w-6xl flex-1 px-6 py-10">
      <header className="flex flex-wrap items-start justify-between gap-6">
        <div className="max-w-2xl">
          <p className="eyebrow">Series</p>
          <h1 className="mt-2 text-4xl font-bold leading-tight">{series.title}</h1>
          <p className="mt-3 text-sm leading-relaxed text-muted-foreground">
            {series.logline ?? series.premise}
          </p>
          {series.visualStyle ? (
            <p className="mt-2 font-mono text-xs text-muted-foreground/80">
              Look: {series.visualStyle}
            </p>
          ) : null}
        </div>
        <div className="flex items-center gap-3">
          {series.status === "failed" ? (
            <Button
              variant="secondary"
              onClick={() => startTransition(() => retrySeries(seriesId))}
            >
              Retry planning
            </Button>
          ) : null}
          <Button
            variant="ghost"
            className="text-muted-foreground hover:text-destructive"
            onClick={() => {
              if (confirm("Delete this series and all its media records?")) {
                startTransition(() => deleteSeries(seriesId));
              }
            }}
          >
            Delete
          </Button>
        </div>
      </header>

      {series.error ? (
        <div className="mt-6 rounded-lg border border-destructive/40 bg-destructive/10 p-4 text-sm">
          <span className="font-mono text-xs uppercase tracking-widest text-destructive">
            Production halted
          </span>
          <p className="mt-1 text-foreground/90">{series.error}</p>
        </div>
      ) : null}

      <div className="mt-10 grid gap-10 lg:grid-cols-[1fr_320px]">
        <section className="min-w-0 space-y-6">
          <h2 className="text-lg font-bold">Episodes</h2>
          {state.episodes.length === 0 ? (
            <div className="rounded-xl border border-dashed p-10 text-center text-sm text-muted-foreground">
              The showrunner is still breaking the story…
            </div>
          ) : (
            state.episodes.map((ep) => (
              <EpisodeCard
                key={ep.id}
                episode={ep}
                seriesId={seriesId}
                seriesReady={series.status === "ready"}
                shots={state.shots.filter((sh) => sh.episodeId === ep.id)}
                clips={state.clips}
                renders={state.renders.filter((r) => r.episodeId === ep.id)}
              />
            ))
          )}
        </section>

        <aside className="space-y-8">
          <CharacterBible characters={state.characters} />
          <CallSheet events={state.events} />
        </aside>
      </div>
    </main>
  );
}

/* ------------------------------ episodes ------------------------------ */

function EpisodeCard({
  episode,
  seriesId,
  seriesReady,
  shots,
  clips,
  renders,
}: {
  episode: EpisodeState;
  seriesId: string;
  seriesReady: boolean;
  shots: ShotState[];
  clips: ClipState[];
  renders: RenderState[];
}) {
  const [pending, startTransition] = useTransition();
  const approved = shots.filter((s) => s.status === "approved").length;
  const progress = shots.length ? (approved / shots.length) * 100 : 0;

  return (
    <article className="rounded-xl border bg-card p-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <p className="font-mono text-xs tracking-widest text-muted-foreground">
            EP {String(episode.index).padStart(2, "0")}
          </p>
          <h3 className="mt-1 font-heading text-xl font-bold">{episode.title}</h3>
          {episode.hook ? (
            <p className="mt-1 text-sm text-primary/90">“{episode.hook}”</p>
          ) : null}
        </div>
        <div className="flex items-center gap-3">
          <Badge
            variant={episode.status === "failed" ? "destructive" : "secondary"}
            className={cn(
              "font-mono text-[10px] uppercase tracking-wider",
              episode.status === "ready" && "bg-[var(--verified)]/15 text-[var(--verified)]",
              isBusy(episode.status) && "animate-pulse",
            )}
          >
            {EPISODE_STATUS_COPY[episode.status] ?? episode.status}
          </Badge>
          {episode.status === "planned" && seriesReady ? (
            <Button
              size="sm"
              disabled={pending}
              onClick={() => startTransition(() => generateEpisode(seriesId, episode.id))}
            >
              Shoot this episode
            </Button>
          ) : null}
          {episode.status === "failed" ? (
            <Button
              size="sm"
              variant="secondary"
              disabled={pending}
              onClick={() => startTransition(() => generateEpisode(seriesId, episode.id))}
            >
              Reshoot
            </Button>
          ) : null}
        </div>
      </div>

      {shots.length > 0 ? (
        <div className="mt-5">
          <div className="flex items-center justify-between">
            <p className="font-mono text-xs text-muted-foreground">
              {approved}/{shots.length} shots approved
            </p>
            {isBusy(episode.status) ? (
              <p className="font-mono text-xs text-muted-foreground">rolling…</p>
            ) : null}
          </div>
          <Progress value={progress} className="mt-2 h-1.5" />
          <div className="mt-4 flex flex-wrap gap-2">
            {shots
              .sort((a, b) => a.index - b.index)
              .map((shot) => (
                <ShotTile key={shot.id} shot={shot} clips={clips.filter((c) => c.shotId === shot.id)} />
              ))}
          </div>
        </div>
      ) : null}

      {renders.length > 0 ? (
        <div className="mt-6 border-t pt-5">
          <p className="eyebrow mb-3">Platform cuts</p>
          <div className="flex flex-wrap gap-3">
            {renders.map((r) => (
              <RenderChip key={r.id} render={r} episode={episode} />
            ))}
          </div>
        </div>
      ) : null}

      {episode.cliffhanger ? (
        <p className="mt-5 border-l-2 border-primary/60 pl-3 text-sm italic text-muted-foreground">
          Ends on: {episode.cliffhanger}
        </p>
      ) : null}
    </article>
  );
}

function ShotTile({ shot, clips }: { shot: ShotState; clips: ClipState[] }) {
  const best = [...clips]
    .filter((c) => c.mediaUrl)
    .sort((a, b) => (b.verifierScore ?? -1) - (a.verifierScore ?? -1))[0];
  const score = best?.verifierScore;

  return (
    <Dialog>
      <DialogTrigger asChild>
        <button
          className="group w-16 text-left focus-visible:outline-2 focus-visible:outline-ring"
          title={`Shot ${shot.index}: ${shot.scene}`}
        >
          <div
            className={cn(
              "aspect-[9/16] w-full rounded-md border border-white/10 transition-transform group-hover:scale-105",
              SHOT_TILE[shot.status] ?? "bg-muted",
            )}
          />
          <p className="mt-1 truncate font-mono text-[10px] text-muted-foreground">
            {String(shot.index).padStart(2, "0")}
            {typeof score === "number" ? ` · ${Math.round(score)}` : ""}
            {shot.attempts > 1 ? ` · t${shot.attempts}` : ""}
          </p>
        </button>
      </DialogTrigger>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle className="font-heading">
            Shot {String(shot.index).padStart(2, "0")}
          </DialogTitle>
        </DialogHeader>
        {best?.mediaUrl ? (
          <video
            src={best.mediaUrl}
            controls
            playsInline
            className="mx-auto aspect-[9/16] w-full max-w-[260px] rounded-lg bg-black"
          />
        ) : (
          <div className="mx-auto flex aspect-[9/16] w-full max-w-[260px] items-center justify-center rounded-lg border border-dashed text-center font-mono text-xs text-muted-foreground">
            {shot.status === "generating"
              ? "HappyHorse is rendering…"
              : shot.status === "verifying"
                ? "Qwen-VL is checking continuity…"
                : "No take yet"}
          </div>
        )}
        <dl className="space-y-2 text-sm">
          <div>
            <dt className="eyebrow">Scene</dt>
            <dd className="mt-1">{shot.scene}</dd>
          </div>
          {shot.dialogue ? (
            <div>
              <dt className="eyebrow">Dialogue</dt>
              <dd className="mt-1 italic">“{shot.dialogue}”</dd>
            </div>
          ) : null}
          {shot.camera ? (
            <div>
              <dt className="eyebrow">Camera</dt>
              <dd className="mt-1">{shot.camera}</dd>
            </div>
          ) : null}
          {best?.verifierNotes ? (
            <div>
              <dt className="eyebrow">
                Verifier · {typeof score === "number" ? `${Math.round(score)}/100` : "—"}
              </dt>
              <dd className="mt-1 text-muted-foreground">{best.verifierNotes}</dd>
            </div>
          ) : null}
        </dl>
      </DialogContent>
    </Dialog>
  );
}

function RenderChip({ render, episode }: { render: RenderState; episode: EpisodeState }) {
  if (render.status !== "ready" || !render.mediaUrl) {
    return (
      <span className="rounded-full border px-4 py-2 font-mono text-xs text-muted-foreground">
        {PLATFORM_LABEL[render.platform]} · {render.status}
      </span>
    );
  }
  return (
    <Dialog>
      <DialogTrigger asChild>
        <button className="rounded-full border border-primary/50 bg-primary/10 px-4 py-2 font-mono text-xs font-semibold text-primary transition-colors hover:bg-primary/20">
          ▶ {PLATFORM_LABEL[render.platform]}
        </button>
      </DialogTrigger>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle className="font-heading">
            EP {String(episode.index).padStart(2, "0")} — {PLATFORM_LABEL[render.platform]} cut
          </DialogTitle>
        </DialogHeader>
        <video
          src={render.mediaUrl}
          controls
          playsInline
          className="mx-auto aspect-[9/16] w-full max-w-[280px] rounded-lg bg-black"
        />
        <Button asChild variant="secondary" className="w-full">
          <a href={render.mediaUrl} download={`${episode.title}-${render.platform}.mp4`}>
            Download MP4
          </a>
        </Button>
      </DialogContent>
    </Dialog>
  );
}

/* --------------------------- character bible --------------------------- */

function CharacterBible({ characters }: { characters: CharacterState[] }) {
  return (
    <section>
      <h2 className="text-lg font-bold">Character bible</h2>
      <p className="mt-1 text-xs text-muted-foreground">
        Locked references — every clip is verified against these faces.
      </p>
      <div className="mt-4 space-y-4">
        {characters.length === 0 ? (
          <p className="rounded-lg border border-dashed p-6 text-center font-mono text-xs text-muted-foreground">
            Casting hasn&apos;t started yet
          </p>
        ) : (
          characters.map((c) => (
            <div key={c.id} className="rounded-xl border bg-card p-4">
              <div className="flex items-center justify-between">
                <h3 className="font-heading font-bold">{c.name}</h3>
                <span className="font-mono text-[10px] uppercase tracking-widest text-muted-foreground">
                  {c.role ?? ""}
                </span>
              </div>
              <div className="mt-3 flex gap-2">
                {c.referenceImages.length ? (
                  c.referenceImages.map((r) => (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img
                      key={r.url}
                      src={r.url}
                      alt={`${c.name} — ${r.kind}`}
                      className="h-24 w-[4.5rem] rounded-md border border-white/10 object-cover"
                    />
                  ))
                ) : (
                  <div
                    className={cn(
                      "flex h-24 w-full items-center justify-center rounded-md border border-dashed font-mono text-[10px] text-muted-foreground",
                      c.status === "generating" && "animate-pulse",
                    )}
                  >
                    {c.status === "generating" ? "In the makeup chair…" : "Awaiting casting"}
                  </div>
                )}
              </div>
              <p className="mt-3 line-clamp-3 text-xs leading-relaxed text-muted-foreground">
                {c.appearance}
              </p>
            </div>
          ))
        )}
      </div>
    </section>
  );
}

/* ------------------------------ call sheet ------------------------------ */

function CallSheet({ events }: { events: EventState[] }) {
  return (
    <section>
      <h2 className="text-lg font-bold">Call sheet</h2>
      <p className="mt-1 text-xs text-muted-foreground">Live from the pipeline.</p>
      <ScrollArea className="mt-4 h-96 rounded-xl border bg-[oklch(0.16_0.025_300)] p-4">
        <ol className="space-y-3">
          {events.length === 0 ? (
            <li className="font-mono text-xs text-muted-foreground">Quiet on set…</li>
          ) : (
            events.map((e) => (
              <li key={e.id} className="font-mono text-xs leading-relaxed">
                <span className="text-muted-foreground/70">
                  {new Date(e.createdAt).toLocaleTimeString([], {
                    hour: "2-digit",
                    minute: "2-digit",
                    second: "2-digit",
                  })}
                </span>{" "}
                <span
                  className={cn(
                    "uppercase tracking-widest",
                    e.level === "error"
                      ? "text-destructive"
                      : e.level === "warn"
                        ? "text-primary"
                        : "text-muted-foreground",
                  )}
                >
                  [{e.stage}]
                </span>{" "}
                <span className="text-foreground/90">{e.message}</span>
              </li>
            ))
          )}
        </ol>
      </ScrollArea>
    </section>
  );
}
