import Link from "next/link";
import { requireSession } from "@/lib/session";
import { SignOutButton } from "@/components/studio/sign-out-button";

export default async function StudioLayout({ children }: { children: React.ReactNode }) {
  const session = await requireSession();
  return (
    <div className="flex min-h-screen flex-col">
      <header className="sticky top-0 z-20 border-b bg-background/85 backdrop-blur">
        <div className="mx-auto flex w-full max-w-6xl items-center justify-between px-6 py-4">
          <Link href="/studio" className="font-heading text-lg font-bold tracking-tight">
            Cliff<span className="text-primary">Hanger</span>
            <span className="ml-3 align-middle font-mono text-[10px] uppercase tracking-[0.2em] text-muted-foreground">
              Studio
            </span>
          </Link>
          <div className="flex items-center gap-4">
            <span className="hidden text-sm text-muted-foreground sm:inline">
              {session.user.name}
            </span>
            <SignOutButton />
          </div>
        </div>
      </header>
      {children}
    </div>
  );
}
