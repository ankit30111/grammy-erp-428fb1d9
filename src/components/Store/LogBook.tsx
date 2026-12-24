
import { find, textOf } from "@/lib/find";
import { CloseNote } from "@/components/ui/close-note";
import { useState, memo } from "react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { MovementFilters } from "./LogBook/MovementFilters";
import { MovementTable } from "./LogBook/MovementTable";
import { EmptyState } from "./LogBook/EmptyState";
import { LoadingState } from "./LogBook/LoadingState";
import { useMovementData } from "./LogBook/useMovementData";

const LogBook = memo(() => {
  const [filterType, setFilterType] = useState<string>("all");
  const [searchTerm, setSearchTerm] = useState("");

  const { movements, isLoading, refetch } = useMovementData(filterType);

  // Client-side filtering for search functionality
  const { rows: filteredMovements, close } = find(movements, searchTerm, (m) => textOf(m.parts?.part_code, m.parts?.name, m.reference_number, m.notes, m.movement_type));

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

          {filteredMovements.length === 0 ? (
            <EmptyState totalMovements={movements.length} />
          ) : (
            <MovementTable movements={filteredMovements} />
          )}
        </CardContent>
      </Card>
    </div>
  );
});

LogBook.displayName = "LogBook";

export default LogBook;
