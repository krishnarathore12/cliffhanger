import Link from "next/link";
import { headers } from "next/headers";
import { auth } from "@/lib/auth";
import { Button } from "@/components/ui/button";

const PIPELINE = [
  ["QWEN", "expands one prompt into a hook-first shot list — scene, dialogue, camera"],
  ["QWEN-IMAGE", "casts a character bible: reference faces locked for the whole series"],
  ["HAPPYHORSE", "renders each shot subject-to-video with native lip-synced audio"],
  ["QWEN-VL", "verifies every clip against the bible; drift triggers a reshoot"],
  ["REMOTION", "assembles three platform cuts — captions, safe zones, follow card"],
] as const;

export default async function Landing() {
  const session = await auth.api.getSession({ headers: await headers() });
  const cta = session ? "/studio" : "/sign-up";

  return (
    <main className="flex-1">
      <header className="mx-auto flex w-full max-w-6xl items-center justify-between px-6 py-6">
        <div className="font-heading text-xl font-bold tracking-tight">
          Cliff<span className="text-primary">Hanger</span>
        </div>
        <nav className="flex items-center gap-3">
          {session ? (
            <Button asChild>
              <Link href="/studio">Open studio</Link>
            </Button>
          ) : (
            <>
              <Button asChild variant="ghost">
                <Link href="/sign-in">Sign in</Link>
              </Button>
              <Button asChild>
                <Link href="/sign-up">Start a series</Link>
              </Button>
            </>
          )}
        </nav>
      </header>

      <section className="mx-auto grid w-full max-w-6xl gap-16 px-6 pb-24 pt-12 md:grid-cols-[1.2fr_0.8fr] md:pt-20">
        <div className="flex flex-col justify-center">
          <p className="eyebrow mb-6">The AI showrunner</p>
          <h1 className="max-w-xl text-5xl font-bold leading-[1.04] md:text-7xl">
            Every episode ends on a cliff.
          </h1>
          <p className="mt-7 max-w-lg text-lg leading-relaxed text-muted-foreground">
            CliffHanger turns one prompt into a serialized short-form show —
            and the characters keep the same face in part one, part five, and
            part fifty. That&apos;s the thing one-shot AI video can&apos;t do, and the
            reason people tap follow.
          </p>
          <div className="mt-9 flex items-center gap-4">
            <Button asChild size="lg" className="text-base font-semibold">
              <Link href={cta}>Write your premise</Link>
            </Button>
            <span className="text-sm text-muted-foreground">
              One prompt → a platform-ready series
            </span>
          </div>

          <ol className="mt-16 max-w-xl space-y-0 border-t">
            {PIPELINE.map(([name, does]) => (
              <li key={name} className="flex items-baseline gap-5 border-b py-4">
                <span className="w-32 shrink-0 font-mono text-xs font-semibold tracking-widest text-primary">
                  {name}
                </span>
                <span className="text-sm text-muted-foreground">{does}</span>
              </li>
            ))}
          </ol>
        </div>

        {/* Signature: a live 9:16 frame ending on the follow card. */}
        <div className="flex items-center justify-center">
          <div className="relative aspect-[9/16] w-full max-w-[300px] overflow-hidden rounded-[2rem] border border-border bg-[oklch(0.13_0.03_300)] shadow-[0_40px_120px_-30px_oklch(0.88_0.16_95/0.25)]">
            <div className="absolute left-4 top-4 z-10 rounded-full bg-black/50 px-3 py-1 font-mono text-[10px] uppercase tracking-widest text-white/80">
              AI-generated
            </div>
            <div className="absolute inset-0 animate-[sceneA_9s_ease-in-out_infinite] bg-[linear-gradient(160deg,oklch(0.3_0.08_270),oklch(0.2_0.05_320))]" />
            <div className="absolute inset-0 flex flex-col items-center justify-center px-6 text-center">
              <p className="animate-[hookline_9s_ease-in-out_infinite] font-heading text-2xl font-bold leading-snug text-white">
                She was never supposed to open that door
              </p>
              <div className="mt-10 animate-[followcard_9s_ease-in-out_infinite] rounded-full bg-primary px-6 py-3 font-heading text-sm font-extrabold uppercase tracking-wide text-primary-foreground">
                Follow for Part 2
              </div>
            </div>
            <div className="absolute bottom-5 left-0 right-0 px-6 text-center">
              <p className="font-mono text-[10px] uppercase tracking-widest text-white/40">
                Ep 1 · The Door · 0:42
              </p>
            </div>
          </div>
        </div>
      </section>

      <style>{`
        @keyframes sceneA { 0%,100% { filter: brightness(1); } 50% { filter: brightness(1.25); } }
        @keyframes hookline { 0% { opacity: 0; transform: translateY(14px); } 12%, 60% { opacity: 1; transform: translateY(0); } 78%, 100% { opacity: 0.25; } }
        @keyframes followcard { 0%, 55% { opacity: 0; transform: scale(0.9); } 70%, 92% { opacity: 1; transform: scale(1); } 100% { opacity: 0; } }
      `}</style>

      <footer className="border-t">
        <div className="mx-auto flex w-full max-w-6xl items-center justify-between px-6 py-8 text-xs text-muted-foreground">
          <span className="font-mono uppercase tracking-widest">CliffHanger</span>
          <span>Qwen · Qwen-Image · HappyHorse · Qwen-VL · Remotion — on Alibaba Cloud</span>
        </div>
      </footer>
    </main>
  );
}
