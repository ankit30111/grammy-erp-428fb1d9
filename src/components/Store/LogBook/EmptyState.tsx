import { EmptyState as Quiet } from "@/components/ui/meter";

export const EmptyState = ({ totalMovements }: { totalMovements: number }) => (totalMovements
  ? <Quiet title="No movement matches" hint="Try another word or another kind of movement." />
  : <Quiet title="Nothing has moved yet" hint="Receipts, issues to production, returns and counts all show here." />);
