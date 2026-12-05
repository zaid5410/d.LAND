import Link from "next/link";
import type { ComponentProps, ReactNode } from "react";

/**
 * Button styles (ticket 26, D22). `primary` is the one main action on a page or
 * panel; `secondary` sits beside it; `quiet` is a text-weight action; `inverse`
 * is a secondary button on navy; `danger` and `danger-secondary` are for
 * actions that delete data, such as resetting the demo.
 */
export type ButtonVariant = "primary" | "secondary" | "quiet" | "inverse" | "danger" | "danger-secondary";

const VARIANT: Readonly<Record<ButtonVariant, string>> = {
  primary: "bg-teal text-white hover:bg-teal-hover hover:text-white",
  secondary: "border border-field bg-white text-navy-700 hover:bg-line-soft hover:text-navy-700",
  quiet: "text-teal underline underline-offset-2 hover:text-teal-hover",
  inverse: "bg-white text-navy hover:bg-line-soft hover:text-navy",
  danger: "border border-red bg-red text-white hover:bg-red-ink hover:text-white",
  "danger-secondary": "border border-red bg-white text-red hover:bg-red-wash hover:text-red",
};

/** `md` is the standard 44 px control; `sm` is for buttons inside table rows. */
export type ButtonSize = "md" | "sm";
const SIZE: Readonly<Record<ButtonSize, string>> = {
  md: "min-h-11 px-[18px] py-2.5 text-[15px]",
  sm: "min-h-11 px-3 py-2 text-[13px]",
};

/** The classes for a button of this variant and size. */
export function buttonClass(variant: ButtonVariant = "primary", size: ButtonSize = "md"): string {
  return `inline-flex items-center justify-center gap-2 rounded-control text-center font-semibold no-underline disabled:cursor-not-allowed disabled:opacity-70 ${SIZE[size]} ${VARIANT[variant]}`;
}

type ButtonProps = { variant?: ButtonVariant; size?: ButtonSize } & ComponentProps<"button">;

/** A `<button>`. Defaults to `type="button"`, so it never submits a form by accident. */
export function Button({ variant, size, className = "", type = "button", ...rest }: ButtonProps) {
  return <button type={type} className={`${buttonClass(variant, size)} ${className}`} {...rest} />;
}

/** A link that looks like a button, for actions that go to another page. */
export function ButtonLink({
  href,
  children,
  variant,
  size,
  className = "",
}: {
  href: string;
  children: ReactNode;
  variant?: ButtonVariant;
  size?: ButtonSize;
  className?: string;
}) {
  return (
    <Link href={href} className={`${buttonClass(variant, size)} ${className}`}>
      {children}
    </Link>
  );
}
