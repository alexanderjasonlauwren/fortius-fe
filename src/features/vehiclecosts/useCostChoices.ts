import { useQuery } from "@tanstack/react-query";
import { getExpenseCategories } from "@/features/expensecategories/api/expenseCategoryApi";
import { holds } from "@/features/rbac/holds";
import { PERMISSIONS } from "@/features/rbac/permissions";
import { getCostTrucks } from "@/features/vehiclecosts/api/truckApi";
import { scopeKey } from "@/lib/scope";

/** The categories and trucks a cost form offers. */
export function useCostChoices(enabled: boolean) {
  const on = enabled && holds(PERMISSIONS.EXPENSE_CATEGORIES_VIEW);
  const categories = useQuery({ queryKey: [...scopeKey(), "expense-categories"], queryFn: getExpenseCategories, enabled: on });
  const trucks = useQuery({ queryKey: [...scopeKey(), "expense-categories", "trucks"], queryFn: getCostTrucks, enabled: on });
  return { categories: categories.data ?? [], trucks: trucks.data ?? [] };
}
