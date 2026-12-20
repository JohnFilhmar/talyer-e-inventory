import type { RestockPayload } from '@/types/stock';
import type { CreateStockFormData } from '@/utils/validators/stock';

/**
 * Turn the Add Stock form into the POST /stock/restock body. Blank supplier and
 * location are left out, and cost is sent only when the user may set it: the
 * API answers 403 to a cost price from anyone but an admin.
 *
 * @param data - The submitted Add Stock form.
 * @param canSetCost - Whether the user is an admin.
 * @returns The request body.
 */
export function toRestockPayload(data: CreateStockFormData, canSetCost: boolean): RestockPayload {
  return {
    product: data.product,
    branch: data.branch,
    quantity: data.quantity,
    ...(canSetCost && { costPrice: data.costPrice }),
    sellingPrice: data.sellingPrice,
    reorderPoint: data.reorderPoint,
    reorderQuantity: data.reorderQuantity,
    supplier: data.supplier || undefined,
    location: data.location || undefined,
  };
}
