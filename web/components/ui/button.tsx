import { Slot } from "@radix-ui/react-slot";
import { cva } from "class-variance-authority";
import type { ComponentProps } from "react";

const styles = cva(
  "control focus-visible:outline-2 focus-visible:outline-offset-2",
  {
    variants: { variant: { primary: "primary", secondary: "" } },
    defaultVariants: { variant: "secondary" },
  },
);

export function Button({
  asChild,
  variant,
  className,
  ...props
}: ComponentProps<"button"> & {
  asChild?: boolean;
  variant?: "primary" | "secondary";
}) {
  const Component = asChild ? Slot : "button";
  return <Component className={styles({ variant, className })} {...props} />;
}
