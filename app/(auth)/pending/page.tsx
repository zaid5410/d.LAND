import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { getCurrentUser } from "@/lib/auth/session";
import { AuthCard } from "../auth-card";

export const metadata: Metadata = { title: "Waiting for activation" };

// Shown after sign-up, and when a pending account signs in (ticket 21;
// ARCHITECTURE.md §10.6). Public. It shows no account details, and the same
// page follows a sign-up with an email that already has an account, so it
// does not reveal which emails are registered.

export default async function PendingPage() {
  if (await getCurrentUser()) redirect("/");

  return (
    <AuthCard
      title="Waiting for activation"
      intro="Your account is waiting for an administrator to activate it."
      label="Account status"
    >
      <div className="flex flex-col gap-3 text-[15px] text-body">
        <p>You can sign in once your account is active. Nothing in the demonstration can be seen until then.</p>
        <p>
          If you already have an active account, <Link href="/login">sign in</Link> instead.
        </p>
      </div>
    </AuthCard>
  );
}
