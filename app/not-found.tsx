import { ButtonLink, Main } from "@/components/ui";

export default function NotFound() {
  return (
    <Main>
      <div className="flex flex-col items-start gap-3">
        <h1 className="text-3xl font-bold text-navy">Page not found</h1>
        <p className="text-[15px] text-muted">
          This mockup includes worked examples for parcels DL-SEL-001 and DL-WPK-002 only.
        </p>
        <ButtonLink href="/land">Go to the land register</ButtonLink>
      </div>
    </Main>
  );
}
