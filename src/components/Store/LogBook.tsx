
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
  const filteredMovements = movements.filter(movement => {
    if (searchTerm.trim()) {
      const search = searchTerm.toLowerCase();
      return (
        movement.parts?.part_code?.toLowerCase().includes(search) ||
        movement.parts?.name?.toLowerCase().includes(search) ||
        movement.reference_number?.toLowerCase().includes(search) ||
        movement.notes?.toLowerCase().includes(search) ||
        movement.movement_type?.toLowerCase().includes(search)
      );
    }
    return true;
  });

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
