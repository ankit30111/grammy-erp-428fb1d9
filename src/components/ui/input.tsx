import * as React from "react"

import { cn } from "@/lib/utils"

const Input = React.forwardRef<HTMLInputElement, React.ComponentProps<"input">>(
  ({ className, type, onClick, ...props }, ref) => {
    return (
      <input
        type={type}
        className={cn(
          "flex h-10 w-full rounded-md border border-input bg-card px-3 py-2 text-base ring-offset-background transition-[border-color,box-shadow] duration-150 hover:border-primary/35 file:border-0 file:bg-transparent file:text-sm file:font-medium file:text-foreground placeholder:text-muted-foreground focus-visible:outline-none focus-visible:border-primary focus-visible:ring-[3px] focus-visible:ring-primary/15 focus-visible:ring-offset-0 disabled:cursor-not-allowed disabled:opacity-50 md:text-sm",
          className
        )}
        ref={ref}
        // A click anywhere in a date opens the calendar, not only one on its small icon. Typing still works.
        onClick={type === "date" ? (e) => { onClick?.(e); try { e.currentTarget.showPicker(); } catch { /* an older browser: its icon opens it */ } } : onClick}
        {...props}
      />
    )
  }
)
Input.displayName = "Input"

export { Input }
