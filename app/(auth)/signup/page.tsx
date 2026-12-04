import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { SignupForm } from "@/components/auth/signup-form";
import { getCurrentUser } from "@/lib/auth/session";
import { AuthCard } from "../auth-card";

export const metadata: Metadata = { title: "Request an account" };

// Sign up (ticket 21; ARCHITECTURE.md §10.6). Public. Creates a pending
// account, which an administrator must activate before it can sign in.

export default async function SignupPage() {
  if (await getCurrentUser()) redirect("/");

  return (
    <AuthCard
      title="Request an account"
      intro="An administrator activates each new account before it can be used."
      label="Request an account"
    >
      <SignupForm />
    </AuthCard>
  );
}
