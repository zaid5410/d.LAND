import type { Metadata } from "next";
import { AuthCard } from "@/app/(auth)/auth-card";
import { PasswordForm } from "@/components/auth/password-form";
import { requireSignedIn } from "@/lib/auth/session";

export const metadata: Metadata = { title: "Change password" };

// Change your own password (ticket 22; ARCHITECTURE.md §10.6). Any signed-in
// user can open it. After an administrator resets a password, every other
// page sends the user here (requireUser()), until they choose a new one.

export default async function ChangePasswordPage() {
  // Signed-in, active accounts only, including one that must change its password. Always first.
  const user = await requireSignedIn();
  const forced = user.mustChangePassword;

  return (
    <AuthCard
      title={forced ? "Choose a new password" : "Change password"}
      intro={
        forced
          ? "An administrator reset your password. Choose a new one before you continue."
          : "Your other browsers and devices are signed out when you change it."
      }
      label="Change password"
    >
      <PasswordForm forced={forced} />
    </AuthCard>
  );
}
