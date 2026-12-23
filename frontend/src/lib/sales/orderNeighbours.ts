/**
 * The orders before and after one in a list.
 *
 * @param orderIds - Order ids as the list shows them.
 * @param orderId - The open order.
 * @returns Its neighbours; both undefined when the order is not in the list.
 */
export function orderNeighbours(orderIds: string[], orderId: string): { previous?: string; next?: string } {
  const index = orderIds.indexOf(orderId);
  if (index === -1) return {};
  return { previous: orderIds[index - 1], next: orderIds[index + 1] };
}
