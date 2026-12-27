/**
 * The figures every row of a sales report carries. A sale is an order both
 * completed and paid, counted on the day the later of the two happened; a
 * refund is counted on its own day, so a quiet day can be negative.
 */
export interface ReportFigures {
  orders: number;
  /** Items sold less items returned. */
  units: number;
  sales: number;
  refunds: number;
  net: number;
  vat: number;
  cost: number;
  /** Net sales less VAT and item cost, before rent, salaries and the like. */
  profit: number;
  /** Items sold with no cost on record. They count as costing nothing. */
  unitsWithoutCost: number;
  /** Pesos from parts not in the catalogue whose cost nobody knows. Left out of profit. */
  profitUnknown: number;
}

export interface NamedFigures extends ReportFigures {
  _id?: string;
  name: string;
}

export interface DayFigures extends ReportFigures {
  date: string;
}

/** Orders left out of sales, shown apart from them. */
export interface OutsideFigures {
  orders: number;
  units: number;
  amount: number;
  owed: number;
}

export type ReportOrderKind = 'sale' | 'refund' | 'unpaid' | 'open' | 'cancelled';

export interface ReportOrder {
  _id: string;
  kind: ReportOrderKind;
  at: string;
  orderNumber: string;
  branch: string;
  customer?: string;
  units: number;
  amount: number;
}

export interface SalesReport {
  startDate: string;
  endDate: string;
  totals: ReportFigures;
  branches: NamedFigures[];
  days: DayFigures[];
  products: NamedFigures[];
  staff: NamedFigures[];
  methods: NamedFigures[];
  /** Sales of parts not in the catalogue, by branch. Already in the totals. */
  unlistedParts: NamedFigures[];
  unpaid: OutsideFigures;
  open: OutsideFigures;
  cancelled: OutsideFigures;
  /** Newest first. The totals cover every order even when some are not listed. */
  orders: ReportOrder[];
  ordersNotListed: number;
}

export interface SalesReportParams {
  startDate: string;
  endDate: string;
  branch?: string;
}
