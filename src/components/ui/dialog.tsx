import * as React from "react"
import * as DialogPrimitive from "@radix-ui/react-dialog"
import { X } from "lucide-react"

import { cn } from "@/lib/utils"

const Dialog = DialogPrimitive.Root

const DialogTrigger = DialogPrimitive.Trigger

const DialogPortal = DialogPrimitive.Portal

const DialogClose = DialogPrimitive.Close

const DialogOverlay = React.forwardRef<
  React.ElementRef<typeof DialogPrimitive.Overlay>,
  React.ComponentPropsWithoutRef<typeof DialogPrimitive.Overlay>
>(({ className, ...props }, ref) => (
  <DialogPrimitive.Overlay
    ref={ref}
    className={cn(
      "fixed inset-0 z-50 bg-[hsl(183_40%_7%/0.5)] backdrop-blur-[2px] data-[state=open]:animate-in data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=open]:fade-in-0",
      className
    )}
    {...props}
  />
))
DialogOverlay.displayName = DialogPrimitive.Overlay.displayName

const closeButton = "flex h-8 w-8 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-accent hover:text-accent-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:pointer-events-none"

interface DialogContentProps extends React.ComponentPropsWithoutRef<typeof DialogPrimitive.Content> {
  /** The arrows to the record before and after (RecordNav). They stay next to the close button, in the same place for every record, also while the window scrolls. */
  nav?: React.ReactNode
}

/** A click on a message (its Undo) is not a click beside the window: the window stays. */
const onMessage = (e: Event) => !!(e.target as Element | null)?.closest?.("[data-sonner-toaster]") || !!((e as CustomEvent).detail?.originalEvent?.target as Element | null)?.closest?.("[data-sonner-toaster]");

const DialogContent = React.forwardRef<
  React.ElementRef<typeof DialogPrimitive.Content>,
  DialogContentProps
>(({ className, children, nav, onPointerDownOutside, onInteractOutside, ...props }, ref) => (
  <DialogPortal>
    <DialogOverlay />
    <DialogPrimitive.Content
      ref={ref}
      className={cn(
        // A window with arrows is a column, so that the arrows take no room above the title.
        nav ? "flex flex-col [&>*]:shrink-0" : "grid",
        "fixed left-[50%] top-[50%] z-50 [&>*]:min-w-0 w-[calc(100%-1.5rem)] max-h-[calc(100dvh-1.5rem)] overflow-y-auto max-w-lg translate-x-[-50%] translate-y-[-50%] gap-4 border border-border/60 bg-card p-4 sm:p-6 shadow-lg rounded-xl duration-200 ease-settle data-[state=open]:animate-in data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=open]:fade-in-0 data-[state=closed]:zoom-out-95 data-[state=open]:zoom-in-95 data-[state=closed]:slide-out-to-left-1/2 data-[state=closed]:slide-out-to-top-[48%] data-[state=open]:slide-in-from-left-1/2 data-[state=open]:slide-in-from-top-[48%] sm:rounded-xl",
        className
      )}
      onPointerDownOutside={(e) => { if (onMessage(e)) e.preventDefault(); else onPointerDownOutside?.(e); }}
      onInteractOutside={(e) => { if (onMessage(e)) e.preventDefault(); else onInteractOutside?.(e); }}
      {...props}
    >
      {nav && <div className="window-nav -mb-4"><div>{nav}<DialogPrimitive.Close aria-label="Close" className={closeButton}><X className="h-4 w-4" /></DialogPrimitive.Close></div></div>}
      {children}
      {!nav && <DialogPrimitive.Close className={cn("absolute right-3 top-3", closeButton)}>
        <X className="h-4 w-4" />
        <span className="sr-only">Close</span>
      </DialogPrimitive.Close>}
    </DialogPrimitive.Content>
  </DialogPortal>
))
DialogContent.displayName = DialogPrimitive.Content.displayName

const DialogHeader = ({
  className,
  ...props
}: React.HTMLAttributes<HTMLDivElement>) => (
  <div
    data-window-head=""
    className={cn(
      "flex flex-col space-y-1.5 text-center sm:text-left",
      className
    )}
    {...props}
  />
)
DialogHeader.displayName = "DialogHeader"

const DialogFooter = ({
  className,
  sticky,
  ...props
}: React.HTMLAttributes<HTMLDivElement> & {
  /** For a long window: the buttons stay in sight at its bottom edge. */
  sticky?: boolean
}) => (
  <div
    className={cn(
      sticky ? "window-foot" : "flex flex-col-reverse sm:flex-row sm:justify-end sm:space-x-2",
      className
    )}
    {...props}
  />
)
DialogFooter.displayName = "DialogFooter"

const DialogTitle = React.forwardRef<
  React.ElementRef<typeof DialogPrimitive.Title>,
  React.ComponentPropsWithoutRef<typeof DialogPrimitive.Title>
>(({ className, ...props }, ref) => (
  <DialogPrimitive.Title
    ref={ref}
    className={cn(
      "text-lg font-semibold leading-none tracking-tight",
      className
    )}
    {...props}
  />
))
DialogTitle.displayName = DialogPrimitive.Title.displayName

const DialogDescription = React.forwardRef<
  React.ElementRef<typeof DialogPrimitive.Description>,
  React.ComponentPropsWithoutRef<typeof DialogPrimitive.Description>
>(({ className, ...props }, ref) => (
  <DialogPrimitive.Description
    ref={ref}
    className={cn("text-sm text-muted-foreground", className)}
    {...props}
  />
))
DialogDescription.displayName = DialogPrimitive.Description.displayName

export {
  Dialog,
  DialogPortal,
  DialogOverlay,
  DialogClose,
  DialogTrigger,
  DialogContent,
  DialogHeader,
  DialogFooter,
  DialogTitle,
  DialogDescription,
}
