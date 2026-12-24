import { ArrowDown, ArrowUp, ArrowUpDown } from "lucide-react";
import { TableHead } from "@/components/ui/table";
import { cn } from "@/lib/utils";

/** A column heading that sorts the list. sort is the name of the column, with "-" in front when it runs downwards. */
export function SortHead({ name, sort, onSort, down, className, title, children }: { name: string; sort: string; onSort: (s: string) => void; down?: boolean; className?: string; title?: string; children: string }) {
  const on = sort === name ? "ascending" : sort === `-${name}` ? "descending" : "none", Icon = on === "ascending" ? ArrowUp : on === "descending" ? ArrowDown : ArrowUpDown;
  // the first click takes the useful direction, the second turns it round
  const next = on === "none" ? (down ? `-${name}` : name) : on === "ascending" ? `-${name}` : name;
  return (
    <TableHead aria-sort={on} title={title} className={className}>
      <button type="button" onClick={() => onSort(next)} className={cn("-mx-1 inline-flex items-center gap-1 whitespace-nowrap rounded px-1 py-1 hover:text-foreground", on !== "none" && "text-foreground")}>{children}<Icon className={cn("h-3.5 w-3.5 shrink-0", on === "none" && "opacity-40")} /></button>
    </TableHead>
  );
}
