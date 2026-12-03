/**
 * An option's non-monetised impacts (§8.4), listed as they are recorded. They
 * are never given a money value or netted off against costs.
 */
export function NonMonetisedImpacts({ optionName, impacts }: { optionName: string; impacts: readonly string[] }) {
  if (impacts.length === 0) return <span className="text-subtle">None recorded</span>;
  return (
    <ul aria-label={`Non-monetised impacts of ${optionName}`} className="flex list-disc flex-col gap-0.5 pl-4">
      {impacts.map((x, i) => (
        <li key={`${x}-${i}`}>{x}</li>
      ))}
    </ul>
  );
}
