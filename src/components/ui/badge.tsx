import * as React from "react"
import { cva, type VariantProps } from "class-variance-authority"

import { cn } from "@/lib/utils"
import { plainStatus } from "@/lib/plainStatus"

/** A quiet tinted chip: the colour says how urgent it is, the words say what it is. */
const badgeVariants = cva(
  "inline-flex items-center rounded-full border px-2.5 py-0.5 text-[12.5px] font-semibold leading-[1.35] transition-colors focus:outline-none focus:ring-2 focus:ring-ring focus:ring-offset-2",
  {
    variants: {
      variant: {
        default: "border-primary/15 bg-primary/10 text-primary",
        secondary: "border-border/70 bg-secondary text-muted-foreground",
        destructive: "border-destructive/20 bg-destructive-wash text-destructive",
        outline: "border-border bg-card text-foreground/80",
        warning: "border-warning/20 bg-warning-wash text-warning",
      },
    },
    defaultVariants: {
      variant: "default",
    },
  }
)

export interface BadgeProps
  extends React.HTMLAttributes<HTMLDivElement>,
    VariantProps<typeof badgeVariants> {}

function Badge({ className, variant, children, ...props }: BadgeProps) {
  return (
    <div className={cn(badgeVariants({ variant }), className)} {...props}>
      {/* A code (in the code typeface) stays exactly as it is. */}
      {typeof children === "string" && !/font-mono/.test(className ?? "") ? plainStatus(children) : children}
    </div>
  )
}

export { Badge, badgeVariants }
