import type { UserRole } from './auth';

/** Every kind of entry the server records, with the name people see. */
export const ACTIVITY_ACTION_LABELS = {
  payment: 'Payment changed',
  refund: 'Refund',
  refund_requested: 'Refund requested',
  refund_rejected: 'Refund rejected',
  void: 'Void',
  created: 'Created',
  updated: 'Edited',
  status_changed: 'Status changed',
  price_changed: 'Price changed',
  stock_added: 'Stock added',
  stock_removed: 'Stock removed',
  archived: 'Deactivated',
  restored: 'Reactivated',
  password_changed: 'Password changed',
  login: 'Signed in',
  login_failed: 'Failed sign-in',
  logout: 'Signed out',
} as const;

export type ActivityAction = keyof typeof ACTIVITY_ACTION_LABELS;

/** What kind of record an entry is about, by the server's model name. */
export const ACTIVITY_ENTITY_LABELS: Record<string, string> = {
  SalesOrder: 'Sale',
  ServiceOrder: 'Service job',
  Stock: 'Branch stock',
  StockMovement: 'Stock count',
  StockTransfer: 'Stock transfer',
  Product: 'Product',
  PartPiece: 'Part not in list',
  PartKind: 'Kind of part',
  User: 'Account',
  Branch: 'Branch',
  Category: 'Category',
  Supplier: 'Supplier',
  MotorcycleModel: 'Motorcycle model',
};

/** One thing one person did. Values in `changes` arrive ready to show. */
export interface ActivityEntry {
  _id: string;
  action: ActivityAction;
  entity: string;
  entityId: string;
  label?: string;
  branch?: { _id: string; name: string; code: string } | null;
  actor: { id: string; name: string; role: UserRole };
  changes: { field: string; from: string; to: string }[];
  note?: string;
  /** Only on entries that moved money. `amount` is signed; change given back is not counted. */
  payment?: { amount: number; method?: string; methodBefore?: string; paidBefore?: number; paidAfter?: number };
  createdAt: string;
}

export interface ActivityListParams {
  user?: string;
  branch?: string;
  entity_id?: string;
  action?: ActivityAction;
  money?: 'true';
  startDate?: string;
  endDate?: string;
  page?: number;
  limit?: number;
}
