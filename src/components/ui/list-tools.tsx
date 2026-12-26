import type { ReactNode } from "react";
import { FileSpreadsheet } from "lucide-react";
import { Button } from "@/components/ui/button";
import { saveList } from "@/lib/bulk";
import type { Cell } from "@/lib/xlsxLite";

/** The list as it is filtered now, as an Excel file. */
export function ExcelButton({ name, header, rows, className }: { name: string; header: string[]; rows: () => Cell[][]; className?: string }) {
  return <Button type="button" variant="outline" className={className} title="Download this list as an Excel file" aria-label={`Download ${name} as Excel`} onClick={() => saveList(name, header, rows())}><FileSpreadsheet className="h-4 w-4" /> Excel</Button>;
}

/** What can be done with the ticked rows. It stays in sight while the list is scrolled. */
export function TickBar({ label, text, onClear, children }: { label: string; text: ReactNode; onClear: () => void; children: ReactNode }) {
  return (
    <div role="toolbar" aria-label={label} className="sticky bottom-3 z-20 mx-auto flex w-fit max-w-full flex-wrap items-center justify-center gap-2 rounded-xl border bg-popover p-2 shadow-lg">
      <span className="px-2 text-sm font-medium">{text}</span>{children}<Button size="sm" variant="ghost" onClick={onClear}>Clear</Button>
    </div>
  );
}
