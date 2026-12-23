import { useLocation, useNavigate } from "react-router-dom";

/**
 * Pages that show one record of a list (a plan, a model, a product). The list hands over the records
 * as it shows them, filtered and sorted, so the arrows on the page go in the same order. Opened from
 * somewhere else, the arrows go through all of them.
 */
export function useListNav(pathOf: (id: string) => string, all: string[], current: string | undefined) {
  const { state } = useLocation(), navigate = useNavigate();
  const given = (state as { ids?: string[] } | null)?.ids;
  const ids = given && current && given.includes(current) ? given : all;
  /** Replaces the page in the history: Back leads to the list, not through every record that was passed. */
  const go = (id: string) => navigate(pathOf(id), { state: { ids }, replace: true });
  return { ids, go };
}
