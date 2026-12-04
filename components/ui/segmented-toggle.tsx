/**
 * A segmented toggle: two to four mutually exclusive choices, such as "Hectares"
 * and "Parcel count" on the map (ticket 26, D22). Built from native radio
 * buttons in a fieldset, so arrow keys move between choices and screen readers
 * announce the group, the choice and its position.
 */
export function SegmentedToggle<T extends string>({
  name,
  legend,
  options,
  value,
  onChange,
  hideLegend = false,
  className = "",
}: {
  /** The radio group's name, unique on the page. */
  name: string;
  legend: string;
  options: readonly { value: T; label: string }[];
  value: T;
  onChange: (value: T) => void;
  /** Hides the legend visually; screen readers still read it. */
  hideLegend?: boolean;
  className?: string;
}) {
  return (
    <fieldset className={`flex flex-wrap items-center gap-2 ${className}`}>
      <legend className={hideLegend ? "sr-only" : "mb-1.5 text-[13px] font-semibold text-body"}>{legend}</legend>
      <div className="inline-flex rounded-control border border-field bg-white p-0.5">
        {options.map((o) => (
          <label
            key={o.value}
            className="flex min-h-10 cursor-pointer items-center rounded-[6px] px-3 text-sm font-semibold text-body has-checked:bg-navy has-checked:text-white has-focus-visible:outline-3 has-focus-visible:outline-offset-2 has-focus-visible:outline-teal"
          >
            <input
              type="radio"
              name={name}
              value={o.value}
              checked={o.value === value}
              onChange={() => onChange(o.value)}
              className="sr-only"
            />
            {o.label}
          </label>
        ))}
      </div>
    </fieldset>
  );
}
