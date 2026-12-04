import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { LoginForm } from "@/components/auth/login-form";
import { safeNextPath } from "@/lib/auth/routes";
import { getCurrentUser } from "@/lib/auth/session";
import { AuthCard } from "../auth-card";

export const metadata: Metadata = { title: "Sign in" };

// Sign in (ticket 21; ARCHITECTURE.md §10.6). Public. `next` is where to go
// afterwards, and is followed only if it is a path on this site.

export default async function LoginPage({ searchParams }: PageProps<"/login">) {
  const next = safeNextPath((await searchParams).next);
  // Already signed in: carry on to where they were going.
  if (await getCurrentUser()) redirect(next);

  return (
    <AuthCard title="Sign in" intro="Sign in with the account an administrator has activated for you." label="Sign in">
      <LoginForm next={next} />
    </AuthCard>
  );
}
