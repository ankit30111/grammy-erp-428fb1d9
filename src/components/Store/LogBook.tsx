import { ExcelButton } from "@/components/ui/list-tools";
import { sortRows } from "@/lib/sortRows";
import { format } from "date-fns";
import { MOVEMENT_TYPE_LABELS } from "@/constants/movementTypes";
import { num, plural } from "@/hooks/usePlans";
import { find, textOf } from "@/lib/find";
import { CloseNote } from "@/components/ui/close-note";
import { useState, memo } from "react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { MovementFilters } from "./LogBook/MovementFilters";
import { MovementTable } from "./LogBook/MovementTable";
import { EmptyState } from "./LogBook/EmptyState";
import { LoadingState } from "./LogBook/LoadingState";
import { NEWEST, useMovementData } from "./LogBook/useMovementData";

const LogBook = memo(() => {
  const [filterType, setFilterType] = useState<string>("all");
  const [searchTerm, setSearchTerm] = useState("");

  const { movements, isLoading, refetch } = useMovementData(filterType);

  // Client-side filtering for search functionality
  const [sort, setSort] = useState("");
  const { rows: found, close } = find(movements, searchTerm, (m) => textOf(m.parts?.part_code, m.parts?.name, m.reference_number, m.notes, m.movement_type));

  const filteredMovements = sortRows(found, sort, (m, key) => (key === "code" ? m.parts?.part_code : key === "name" ? m.parts?.name : key === "quantity" ? m.qtyDelta : m.created_at));
  const sheet = () => filteredMovements.map((m) => [format(new Date(m.created_at), "dd-MM-yyyy HH:mm"), (MOVEMENT_TYPE_LABELS as Record<string, string>)[m.movement_type] ?? m.movement_type.replace(/_/g, " ").toLowerCase(), m.parts?.part_code, m.parts?.name, m.qtyDelta, m.location_code, m.balance_after, m.reference_type, m.reference_number, m.notes]);

  if (isLoading) {
    return <LoadingState />;
  }

  return (
    <div className="space-y-6">
      <Card>
        <CardHeader>
          <CardTitle>
            Every movement of material
          </CardTitle>
        </CardHeader>
        <CardContent>
          <CloseNote show={close} q={searchTerm} className="pb-3" />
          <MovementFilters
            searchTerm={searchTerm}
            onSearchChange={setSearchTerm}
            filterType={filterType}
            onFilterChange={setFilterType}
            totalMovements={movements.length}
            onRefresh={refetch}
          />

          {filteredMovements.length > 0 && <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <span className="text-sm text-muted-foreground">{plural(filteredMovements.length, "movement")}{movements.length === NEWEST && `, only the newest ${num(NEWEST)} are searched. Choose one kind to go further back.`}</span>
            <ExcelButton name="Log book" header={["Date", "Movement", "Part code", "Part", "Quantity", "Location", "Balance after", "Reference", "Reference number", "Note"]} rows={sheet} />
          </div>}
          {filteredMovements.length === 0 ? (
            <EmptyState totalMovements={movements.length} />
          ) : (
            <MovementTable movements={filteredMovements} sort={sort} setSort={setSort} />
          )}
        </CardContent>
      </Card>
    </div>
  );
});

LogBook.displayName = "LogBook";

export default LogBook;
