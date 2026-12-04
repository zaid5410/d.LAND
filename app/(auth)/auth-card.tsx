import type { ReactNode } from "react";
import { Main, PageHeader } from "@/components/layout";
import { Card } from "@/components/ui";

/** The narrow card the sign-in, sign-up and pending pages share. */
export function AuthCard({ title, intro, label, children }: { title: string; intro: ReactNode; label: string; children: ReactNode }) {
  return (
    <Main>
      <div className="mx-auto flex w-full max-w-[480px] flex-col gap-6">
        <PageHeader title={title} intro={intro} />
        <Card aria-label={label} className="p-6">
          {children}
        </Card>
      </div>
    </Main>
  );
}
