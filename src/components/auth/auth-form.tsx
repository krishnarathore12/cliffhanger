"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { authClient } from "@/lib/auth-client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

export function AuthForm({ mode }: { mode: "sign-in" | "sign-up" }) {
  const router = useRouter();
  const [pending, setPending] = useState(false);

  async function onSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = new FormData(e.currentTarget);
    const email = String(form.get("email"));
    const password = String(form.get("password"));
    setPending(true);
    const result =
      mode === "sign-up"
        ? await authClient.signUp.email({
            email,
            password,
            name: String(form.get("name") ?? email.split("@")[0]),
          })
        : await authClient.signIn.email({ email, password });
    setPending(false);
    if (result.error) {
      toast.error(result.error.message ?? "Something went wrong. Try again.");
      return;
    }
    router.push("/studio");
    router.refresh();
  }

  return (
    <main className="flex flex-1 items-center justify-center px-6 py-16">
      <div className="w-full max-w-sm">
        <Link href="/" className="font-heading text-lg font-bold">
          Cliff<span className="text-primary">Hanger</span>
        </Link>
        <h1 className="mt-8 text-3xl font-bold">
          {mode === "sign-up" ? "Take the director's chair" : "Back to the studio"}
        </h1>
        <p className="mt-2 text-sm text-muted-foreground">
          {mode === "sign-up"
            ? "Create an account to start your first series."
            : "Sign in to pick up where your story left off."}
        </p>
        <form onSubmit={onSubmit} className="mt-8 space-y-5">
          {mode === "sign-up" ? (
            <div className="space-y-2">
              <Label htmlFor="name">Name</Label>
              <Input id="name" name="name" autoComplete="name" required placeholder="Ada Chen" />
            </div>
          ) : null}
          <div className="space-y-2">
            <Label htmlFor="email">Email</Label>
            <Input
              id="email"
              name="email"
              type="email"
              autoComplete="email"
              required
              placeholder="you@example.com"
            />
          </div>
          <div className="space-y-2">
            <Label htmlFor="password">Password</Label>
            <Input
              id="password"
              name="password"
              type="password"
              autoComplete={mode === "sign-up" ? "new-password" : "current-password"}
              required
              minLength={8}
              placeholder="At least 8 characters"
            />
          </div>
          <Button type="submit" className="w-full font-semibold" disabled={pending}>
            {pending ? "One moment…" : mode === "sign-up" ? "Create account" : "Sign in"}
          </Button>
        </form>
        <p className="mt-6 text-sm text-muted-foreground">
          {mode === "sign-up" ? (
            <>
              Already have an account?{" "}
              <Link className="text-foreground underline underline-offset-4" href="/sign-in">
                Sign in
              </Link>
            </>
          ) : (
            <>
              New here?{" "}
              <Link className="text-foreground underline underline-offset-4" href="/sign-up">
                Create an account
              </Link>
            </>
          )}
        </p>
      </div>
    </main>
  );
}
