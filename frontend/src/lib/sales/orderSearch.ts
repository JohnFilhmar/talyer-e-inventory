import { matchesQuery, rankByQuery } from '@/lib/search/rankByQuery';
import { hasPendingRefund, type OrderItem, type SalesOrder, type SalesOrderListParams } from '@/types/sales';

/** The shops' timezone; the API reads picked dates in it too. */
const SHOP_TIME_ZONE = 'Asia/Manila';

// en-CA writes YYYY-MM-DD, the form date inputs and the API use.
const shopDay = new Intl.DateTimeFormat('en-CA', { timeZone: SHOP_TIME_ZONE });

/** The calendar day at the shop, as `YYYY-MM-DD`. */
export const toShopDay = (instant: Date): string => shopDay.format(instant);

const addDays = (day: string, days: number): string => {
  const date = new Date(`${day}T00:00:00Z`);
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
};

export interface DatePreset {
  label: string;
  startDate: string;
  endDate: string;
}

/**
 * One-tap date ranges for the sales list, in shop days.
 *
 * @param now - The current instant.
 * @returns Today, Yesterday, Last 7 days (today included) and This month.
 */
export function datePresets(now: Date): DatePreset[] {
  const today = toShopDay(now);
  const yesterday = addDays(today, -1);
  return [
    { label: 'Today', startDate: today, endDate: today },
    { label: 'Yesterday', startDate: yesterday, endDate: yesterday },
    { label: 'Last 7 days', startDate: addDays(today, -6), endDate: today },
    { label: 'This month', startDate: `${today.slice(0, 8)}01`, endDate: today },
  ];
}

const idOf = (ref: { _id: string } | string) => (typeof ref === 'string' ? ref : ref._id);

/**
 * Whether an order held on this device fits the list's filters. The server
 * filters its own rows; this is for sales still waiting to sync and for the
 * offline copy, which would otherwise show under any filter.
 *
 * @param order - A queued or cached order.
 * @param params - The list's filters.
 */
export function matchesOrderFilters(order: SalesOrder, params: SalesOrderListParams): boolean {
  if (params.branch && idOf(order.branch) !== params.branch) return false;
  if (params.status && order.status !== params.status) return false;
  if (params.paymentStatus && order.payment.status !== params.paymentStatus) return false;
  if (params.refundRequest && !hasPendingRefund(order)) return false;
  const day = toShopDay(new Date(order.createdAt));
  if (params.startDate && day < params.startDate) return false;
  if (params.endDate && day > params.endDate) return false;
  if (!params.search) return true;
  const texts = [
    order.orderNumber,
    order.customer.name,
    order.customer.phone,
    ...order.items.flatMap((item) => [item.name, item.sku]),
  ];
  return matchesQuery(texts, params.search, new Set());
}

/**
 * The items of an order in one line: "Brake Shoe x2 +1 more". While searching,
 * the item that matched comes first, so it is clear why the order is listed.
 *
 * @param items - The order's items.
 * @param search - The search box text; blank keeps the order's own first item.
 */
export function summarizeItems(items: OrderItem[], search = ''): string {
  const first = rankByQuery(items, search, (item) => [item.name, item.sku])[0] ?? items[0];
  if (!first) return 'No items';
  const rest = items.length - 1;
  return `${first.name || first.sku || 'Item'} x${first.quantity}${rest > 0 ? ` +${rest} more` : ''}`;
}
