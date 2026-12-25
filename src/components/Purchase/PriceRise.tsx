import { TrendingUp } from "lucide-react";
import { dmy } from "@/hooks/usePlans";
import type { Rise } from "@/hooks/usePrices";
import { cn } from "@/lib/utils";

const pct = (n: number) => `${Number(n) < 10 ? Number(n).toLocaleString("en-IN") : Math.round(Number(n)).toLocaleString("en-IN")} %`;
/** Under a price: how much it is above the last one, and where that was. */
export function PriceRise({ rise, className }: { rise?: Rise; className?: string }) {
  if (!rise) return null;
  const was = `${rise.currency === "INR" ? "₹" : `${rise.currency} `}${Number(rise.last_price).toLocaleString("en-IN", { maximumFractionDigits: 4 })}`;
  return <span data-price-rise={rise.part_code} title={rise.vendor ?? undefined} className={cn("mt-0.5 block text-xs font-normal text-warning", className)}><TrendingUp aria-hidden className="mr-1 inline h-3.5 w-3.5" />{pct(rise.percent)} more. {rise.po_number ? `${was} on ${rise.po_number}, ${dmy(rise.po_date!)}` : `${was} is the price of the part`}</span>;
}
