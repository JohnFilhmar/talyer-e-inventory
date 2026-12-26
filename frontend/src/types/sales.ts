/**
 * Sales Order types for Frontend Phase 5
 * Matches backend SalesOrder model schema
 */

// ============ Constants ============

/**
 * Order status options
 */
export const ORDER_STATUS = {
  PENDING: 'pending',
  PROCESSING: 'processing',
  COMPLETED: 'completed',
  CANCELLED: 'cancelled',
} as const;

export type OrderStatus = (typeof ORDER_STATUS)[keyof typeof ORDER_STATUS];

export const ORDER_STATUS_OPTIONS = [
  { value: 'pending', label: 'Pending', color: 'gray' },
  { value: 'processing', label: 'Processing', color: 'yellow' },
  { value: 'completed', label: 'Completed', color: 'green' },
  { value: 'cancelled', label: 'Cancelled', color: 'red' },
] as const;

/**
 * Payment status options
 */
export const PAYMENT_STATUS = {
  PENDING: 'pending',
  PARTIAL: 'partial',
  PAID: 'paid',
  REFUNDED: 'refunded',
} as const;

export type PaymentStatus = (typeof PAYMENT_STATUS)[keyof typeof PAYMENT_STATUS];

export const PAYMENT_STATUS_OPTIONS = [
  { value: 'pending', label: 'Unpaid', color: 'gray' },
  { value: 'partial', label: 'Partial', color: 'yellow' },
  { value: 'paid', label: 'Paid', color: 'green' },
  { value: 'refunded', label: 'Refunded', color: 'red' },
] as const;

/**
 * Payment method options (matches backend exactly)
 */
export const PAYMENT_METHODS = {
  CASH: 'cash',
  CARD: 'card',
  GCASH: 'gcash',
  PAYMAYA: 'paymaya',
  BANK_TRANSFER: 'bank-transfer',
} as const;

export type PaymentMethod = (typeof PAYMENT_METHODS)[keyof typeof PAYMENT_METHODS];

export const PAYMENT_METHOD_OPTIONS = [
  { value: 'cash', label: 'Cash' },
  { value: 'card', label: 'Card' },
  { value: 'gcash', label: 'GCash' },
  { value: 'paymaya', label: 'PayMaya' },
  { value: 'bank-transfer', label: 'Bank Transfer' },
] as const;

/**
 * Valid status transitions.
 *
 * Must mirror `validTransitions` in backend/src/controllers/salesController.js.
 * The server is the authority; this copy exists so the UI only offers moves
 * that will be accepted. Letting them drift means either an option that always
 * 400s, or a legal move the user cannot reach.
 *
 * pending -> completed is deliberate: 'processing' is a real state for an order
 * being picked, but forcing every counter sale through it made the common case
 * a two-step chore, which is why orders were being left at pending.
 */
export const VALID_ORDER_STATUS_TRANSITIONS: Record<OrderStatus, OrderStatus[]> = {
  pending: ['processing', 'completed', 'cancelled'],
  processing: ['completed', 'cancelled'],
  completed: [],
  cancelled: [],
};

// ============ Interfaces ============

/**
 * Customer information embedded in order
 */
export interface OrderCustomer {
  name: string;
  phone?: string;
  email?: string;
  address?: string;
}

/**
 * Order item (line item)
 */
export interface OrderItem {
  _id: string;
  product: OrderProduct | string;
  sku: string;
  name: string;
  quantity: number;
  unitPrice: number;
  discount: number;
  total: number;
}

/**
 * Populated product reference in order item
 */
export interface OrderProduct {
  _id: string;
  sku: string;
  name: string;
  brand?: string;
  images?: Array<{ url: string; isPrimary: boolean }>;
}

/**
 * Tax information
 */
export interface OrderTax {
  rate: number;
  amount: number;
}

/**
 * Payment information
 */
export interface OrderPayment {
  method: PaymentMethod;
  amountPaid: number;
  change: number;
  status: PaymentStatus;
  paidAt?: string;
}

/**
 * User reference in order
 */
export interface OrderUser {
  _id: string;
  name: string;
  email?: string;
}

/**
 * Branch reference in order
 */
export interface OrderBranch {
  _id: string;
  name: string;
  code: string;
  address?: {
    street?: string;
    city?: string;
    province?: string;
    postalCode?: string;
  };
  contact?: {
    phone?: string;
    email?: string;
  };
}

/**
 * Main SalesOrder interface
 */
export interface SalesOrder {
  _id: string;
  orderNumber: string;
  branch: OrderBranch | string;
  customer: OrderCustomer;
  items: OrderItem[];
  subtotal: number;
  tax: OrderTax;
  discount: number;
  total: number;
  payment: OrderPayment;
  status: OrderStatus;
  processedBy: OrderUser | string;
  completedAt?: string;
  notes?: string;
  /** What was voided, oldest first. */
  voids?: OrderVoid[];
  /** Refunds against this order, oldest first (GAP-050). */
  refunds?: OrderRefund[];
  /** Refunds salespeople asked for, oldest first. At most one is pending. */
  refundRequests?: RefundRequest[];
  refundedAmount?: number;
  refundStatus?: RefundStatus;
  createdAt: string;
  updatedAt: string;
}

/** Whether a returned item went back on the shelf or was written off. */
export type RefundDisposition = 'sellable' | 'discarded';

export type RefundStatus = 'none' | 'partial' | 'full';

/** One line of a recorded refund. `item` is the order item's `_id`. */
export interface OrderRefundItem {
  item: string;
  product: string;
  name: string;
  quantity: number;
  amount: number;
  disposition: RefundDisposition;
}

/** A refund recorded on a sales order. The server computes every amount. */
export interface OrderRefund {
  _id: string;
  items: OrderRefundItem[];
  amount: number;
  reason?: string;
  processedBy: { _id: string; name: string } | string;
  createdAt: string;
}

/** A refund a salesperson asked for. Nothing moves until an admin approves it. */
export interface RefundRequest {
  _id: string;
  items: OrderRefundItem[];
  amount: number;
  reason: string;
  status: 'pending' | 'approved' | 'rejected';
  requestedBy: { _id: string; name: string } | string;
  reviewedBy?: { _id: string; name: string } | string;
  reviewedAt?: string;
  reviewNote?: string;
  createdAt: string;
}

/** Body of POST /sales/:id/refund-requests/:requestId/review. A rejection needs a note. */
export interface ReviewRefundPayload {
  decision: 'approved' | 'rejected';
  note?: string;
}

/** The name behind a person reference, which some responses send as a bare id. */
export function personName(person: { name: string } | string | undefined): string {
  return typeof person === 'object' ? person.name : 'a staff member';
}

/** Whether a refund on this order is waiting for an admin. */
export function hasPendingRefund(order: Pick<SalesOrder, 'refundRequests'>): boolean {
  return order.refundRequests?.some(({ status }) => status === 'pending') ?? false;
}

/** Units taken off an order, or the whole order, before it was completed and paid. */
export interface OrderVoid {
  _id: string;
  items: Array<{ product: string; sku?: string; name?: string; quantity: number; unitPrice: number }>;
  wholeOrder: boolean;
  reason: string;
  processedBy: { _id: string; name: string } | string;
  createdAt: string;
}

/** Body of POST /sales/:id/voids. Without items, the whole order. */
export interface VoidOrderPayload {
  items?: Array<{ itemId: string; quantity: number }>;
  reason: string;
}

/**
 * Whether an order can still move to another status. A sale waiting to sync has
 * no order on the server yet, so it cannot.
 */
export function canChangeOrderStatus(order: Pick<SalesOrder, '_id' | 'status'>): boolean {
  return !order._id.startsWith('outbox-') && VALID_ORDER_STATUS_TRANSITIONS[order.status].length > 0;
}

/**
 * Whether units on this order can still be voided. Mirrors utils/salesVoid.js:
 * until it is both completed and paid, after which it is a refund.
 */
export function canVoidOrder(order: Pick<SalesOrder, 'status' | 'payment' | 'refunds'>): boolean {
  if (order.status === 'cancelled' || (order.refunds?.length ?? 0) > 0) return false;
  return !(order.status === 'completed' && ['paid', 'refunded'].includes(order.payment.status));
}

/** Body of POST /sales/:id/refunds. */
export interface RefundOrderPayload {
  items: Array<{ itemId: string; quantity: number; disposition: RefundDisposition }>;
  reason?: string;
}

/**
 * Units of each order item that can still be refunded, keyed by item `_id`.
 */
export function refundableQuantities(order: SalesOrder): Record<string, number> {
  const returned: Record<string, number> = {};
  for (const refund of order.refunds ?? []) {
    for (const line of refund.items) {
      returned[line.item] = (returned[line.item] ?? 0) + line.quantity;
    }
  }
  return Object.fromEntries(
    order.items.map((item) => [item._id, item.quantity - (returned[item._id] ?? 0)])
  );
}

// ============ Request Payloads ============

/**
 * Create order item payload
 */
export interface CreateOrderItemPayload {
  product: string;
  quantity: number;
  discount?: number;
}

/**
 * Create sales order payload
 */
export interface CreateSalesOrderPayload {
  branch: string;
  customer: {
    name: string;
    phone?: string;
    email?: string;
    address?: string;
  };
  items: CreateOrderItemPayload[];
  taxRate?: number;
  discount?: number;
  paymentMethod: PaymentMethod;
  amountPaid?: number;
  notes?: string;
  /**
   * Client-generated idempotency key (UUID). Only set when this create is
   * replayed from the offline outbox — see lib/offline/sync.ts. Letting the
   * server recognise a retried request is what makes blind replay safe.
   */
  clientRequestId?: string;
}

/**
 * Update order status payload
 */
export interface UpdateOrderStatusPayload {
  status: OrderStatus;
}

/**
 * Update payment payload
 */
export interface UpdatePaymentPayload {
  amountPaid?: number;
  paymentMethod?: PaymentMethod;
}

// ============ Query Parameters ============

/**
 * Sales order list query parameters
 */
export interface SalesOrderListParams {
  branch?: string;
  status?: OrderStatus;
  paymentStatus?: PaymentStatus;
  /** Only orders with a refund waiting for an admin. */
  refundRequest?: 'pending';
  startDate?: string;
  endDate?: string;
  search?: string;
  sortBy?: string;
  sortOrder?: 'asc' | 'desc';
  page?: number;
  limit?: number;
}

/**
 * Alias for SalesOrderListParams for use as filters
 */
export type SalesOrderFilters = SalesOrderListParams;

// ============ Stats ============

/**
 * Sales statistics response
 */
/**
 * Mirrors what `GET /api/sales/stats` actually returns.
 *
 * This previously declared a flat shape (`totalOrders`, `todayRevenue`, ...)
 * that the endpoint has never sent. Every read missed, every `?? 0` fallback
 * fired, and all four stat cards showed zero even with real orders in the
 * database — online as well as offline.
 */
export interface SalesStats {
  orders: {
    total: number;
    completed: number;
    cancelled: number;
    pending: number;
    processing: number;
  };
  revenue: {
    total: number;
    today: number;
    month: number;
    averageOrderValue: number;
  };
  payment: {
    paid: number;
    pendingPayment: number;
  };
  /** Revenue above is already net of these. */
  refunds?: {
    orders: number;
    amount: number;
  };
}

// ============ Invoice ============

/**
 * Invoice data for printing
 */
export interface InvoiceData {
  order: SalesOrder;
  company: {
    name: string;
    address?: string;
    phone?: string;
    email?: string;
    logo?: string;
  };
}

// ============ Type Guards ============

export function isPopulatedOrderBranch(branch: OrderBranch | string): branch is OrderBranch {
  return typeof branch === 'object' && '_id' in branch;
}

export function isPopulatedOrderProduct(product: OrderProduct | string): product is OrderProduct {
  return typeof product === 'object' && '_id' in product;
}

export function isPopulatedOrderUser(user: OrderUser | string): user is OrderUser {
  return typeof user === 'object' && '_id' in user;
}

// ============ Helpers ============

/**
 * Get status badge color
 */
export function getOrderStatusColor(status: OrderStatus): string {
  const option = ORDER_STATUS_OPTIONS.find((o) => o.value === status);
  return option?.color ?? 'gray';
}

/**
 * Get payment status badge color
 */
export function getPaymentStatusColor(status: PaymentStatus): string {
  const option = PAYMENT_STATUS_OPTIONS.find((o) => o.value === status);
  return option?.color ?? 'gray';
}

/**
 * Get payment method label
 */
export function getPaymentMethodLabel(method: PaymentMethod): string {
  const option = PAYMENT_METHOD_OPTIONS.find((o) => o.value === method);
  return option?.label ?? method;
}

/**
 * Get valid next statuses for current status
 */
export function getValidNextStatuses(currentStatus: OrderStatus): OrderStatus[] {
  return VALID_ORDER_STATUS_TRANSITIONS[currentStatus] ?? [];
}

/**
 * Check if status transition is valid
 */
export function isValidStatusTransition(from: OrderStatus, to: OrderStatus): boolean {
  return VALID_ORDER_STATUS_TRANSITIONS[from]?.includes(to) ?? false;
}

/**
 * Format phone number for display (09XXXXXXXXX → 09XX XXX XXXX)
 */
export function formatPhoneDisplay(phone?: string): string {
  if (!phone) return '';
  // Remove any non-digit characters
  const digits = phone.replace(/\D/g, '');
  if (digits.length === 11 && digits.startsWith('0')) {
    return `${digits.slice(0, 4)} ${digits.slice(4, 7)} ${digits.slice(7)}`;
  }
  return phone;
}

/**
 * Normalize phone input (9XXXXXXXXX → 09XXXXXXXXX)
 */
export function normalizePhoneNumber(input: string): string {
  // Remove any non-digit characters
  const digits = input.replace(/\D/g, '');
  // If starts with 9 and has 10 digits, prepend 0
  if (digits.length === 10 && digits.startsWith('9')) {
    return `0${digits}`;
  }
  // If already has 11 digits starting with 09, return as is
  if (digits.length === 11 && digits.startsWith('09')) {
    return digits;
  }
  return digits;
}

/**
 * Calculate order item total
 */
export function calculateItemTotal(quantity: number, unitPrice: number, discount: number = 0): number {
  return quantity * unitPrice - discount;
}

/**
 * Calculate order totals the way the server does for new orders: VAT is
 * computed on the subtotal after the order discount (GAP-029), so the screen
 * shows the total the receipt will carry.
 */
export function calculateOrderTotals(
  items: Array<{ quantity: number; unitPrice: number; discount?: number }>,
  taxRate: number = 0,
  orderDiscount: number = 0
): { subtotal: number; taxAmount: number; total: number } {
  const subtotal = items.reduce(
    (sum, item) => sum + calculateItemTotal(item.quantity, item.unitPrice, item.discount ?? 0),
    0
  );
  const taxBase = Math.max(subtotal - orderDiscount, 0);
  const taxAmount = taxBase * (taxRate / 100);
  return { subtotal, taxAmount, total: taxBase + taxAmount };
}
