import { cn } from "@/lib/utils";
/** Said once at a list that takes rows from Excel. A phone has no use for it. */
export const PasteHint = ({ of = "code and quantity", className }: { of?: string; className?: string }) => <p data-paste-hint className={cn("hidden text-xs text-muted-foreground [@media(pointer:fine)]:block", className)}>You can also copy rows with {of} in Excel and paste them here.</p>;
