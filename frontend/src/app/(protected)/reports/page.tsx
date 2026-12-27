'use client';

import React, { Suspense, useState } from 'react';
import Link from 'next/link';
import { BarChart3, ChevronLeft, ChevronRight, Printer } from 'lucide-react';
import { ReportTable, type ReportColumn } from '@/components/reports/ReportTable';
import { Alert } from '@/components/ui/Alert';
import { Button } from '@/components/ui/Button';
import { Spinner } from '@/components/ui/Spinner';
import { useBranches } from '@/hooks/useBranches';
import { useSalesReport } from '@/hooks/useSalesReport';
import { useUrlFilters } from '@/hooks/useUrlFilters';
import { apiErrorMessage } from '@/lib/apiErrorMessage';
import {
  PERIODS, addDays, describeDay, describeRange, isDate, periodRange, previousRange, shopToday, stepPeriod,
  type DateRange, type Period,
} from '@/lib/reports/period';
import type { NamedFigures, OutsideFigures, ReportFigures, ReportOrderKind } from '@/types/report';
import { getPaymentMethodLabel, type PaymentMethod } from '@/types/sales';
import { formatCurrency, formatDateTime } from '@/types/service';

const FILTER_DEFAULTS = {
  period: 'week' as Period, date: '', from: '', to: '', branch: '',
  items: true, profit: true, unpaid: false, open: false, cancelled: false, staff: false, methods: false,
};
const FILTER_PARSERS = {
  period: (raw: string) => PERIODS.find((period) => period === raw) ?? 'week',
};

const PERIOD_LABELS: Record<Period, string> = { day: 'Day', week: 'Week', month: 'Month', custom: 'Custom' };
const SECTIONS = [
  ['items', 'Items'], ['profit', 'Profit'], ['unpaid', 'Unpaid'], ['open', 'Open'],
  ['cancelled', 'Cancelled'], ['staff', 'By staff'], ['methods', 'By payment method'],
] as const;
const KIND_LABELS: Record<ReportOrderKind, string> = {
  sale: 'Sale', refund: 'Refund', unpaid: 'Unpaid', open: 'Open', cancelled: 'Cancelled',
};
/** Orders kept out of sales, and what puts them there. */
const OUTSIDE = [
  { key: 'unpaid', title: 'Unpaid', note: 'Completed, with money still owed. By the day completed.' },
  { key: 'open', title: 'Open', note: 'Not completed yet. By the day created.' },
  { key: 'cancelled', title: 'Cancelled', note: 'By the day created.' },
] as const;

const fieldClass =
  'mt-1 w-full rounded-lg border border-gray-300 bg-white px-3 py-2 text-black focus:border-transparent focus:outline-none focus:ring-2 focus:ring-yellow-400 dark:border-gray-600 dark:bg-gray-800 dark:text-gray-100';

const count = (value: number, one: string) => `${value.toLocaleString('en-PH')} ${one}${Math.abs(value) === 1 ? '' : 's'}`;

function Headline({ label, value }: { label: string; value: string }) {
  return (
    <div className="min-w-0">
      <p className="text-sm text-gray-500">{label}</p>
      <p className="text-base font-bold text-black wrap-anywhere sm:text-2xl dark:text-gray-100">{value}</p>
    </div>
  );
}

function ReportsPageContent() {
  const { filters, setFilters } = useUrlFilters(FILTER_DEFAULTS, FILTER_PARSERS);
  const { period, branch } = filters;
  const [today] = useState(() => shopToday());
  // Held here as well as in the address, which updates a moment later: boxes
  // read from it lagged, and a second quick tick undid the first.
  const [shown, setShown] = useState(() => {
    const { items, profit, unpaid, open, cancelled, staff, methods } = filters;
    return { items, profit, unpaid, open, cancelled, staff, methods };
  });
  const toggleSection = (key: keyof typeof shown, isShown: boolean) => {
    const next = { ...shown, [key]: isShown };
    setShown(next);
    setFilters(next);
  };
  const date = isDate(filters.date) ? filters.date : today;

  const range: DateRange =
    period === 'custom'
      ? { start: isDate(filters.from) ? filters.from : addDays(today, -6), end: isDate(filters.to) ? filters.to : today }
      : periodRange(period, date);
  const before = previousRange(period, range, today);

  const { data: branches } = useBranches();
  const { data: report, error, isLoading, isFetching, refetch, dataUpdatedAt } = useSalesReport({
    startDate: range.start, endDate: range.end, branch: branch || undefined,
  });
  const { data: previous } = useSalesReport({ startDate: before.start, endDate: before.end, branch: branch || undefined });

  const branchName = branch ? (branches?.data.find(({ _id }) => _id === branch)?.name ?? 'One branch') : 'All branches';
  const money: ReportColumn<ReportFigures>[] = [
    { label: 'Sales', value: (row) => formatCurrency(row.sales) },
    { label: 'Refunds', value: (row) => formatCurrency(-row.refunds || 0) },
    { label: 'Net', value: (row) => formatCurrency(row.net) },
  ];
  const profit: ReportColumn<ReportFigures>[] = shown.profit
    ? [{ label: 'Cost', value: (row) => formatCurrency(row.cost) }, { label: 'Profit', value: (row) => formatCurrency(row.profit) }]
    : [];
  const orders: ReportColumn<ReportFigures> = { label: 'Orders', value: (row) => row.orders.toLocaleString('en-PH') };
  const items: ReportColumn<ReportFigures> = { label: 'Items', value: (row) => row.units.toLocaleString('en-PH') };
  const allColumns = [orders, items, ...money, ...profit];
  const named = (label: string): ReportColumn<NamedFigures> => ({ label, value: (row) => row.name });
  const listedOrders = report?.orders.filter(({ kind }) => kind === 'sale' || kind === 'refund' || shown[kind]) ?? [];

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex items-center gap-3">
          <div className="rounded-lg bg-yellow-100 p-2 print:hidden dark:bg-yellow-900/30">
            <BarChart3 className="h-6 w-6 text-yellow-700 dark:text-yellow-400" />
          </div>
          <div>
            <h1 className="text-2xl font-bold text-gray-900 dark:text-gray-100">Sales report</h1>
            <p className="text-sm text-gray-500 dark:text-gray-400">{branchName}, {describeRange(range)}</p>
          </div>
        </div>
        <div className="flex flex-wrap gap-2 print:hidden">
          <Button variant="secondary" onClick={() => refetch()} isLoading={isFetching}>Refresh</Button>
          <Button variant="outline" onClick={() => window.print()} disabled={!report}>
            <Printer className="mr-2 h-4 w-4" />
            Print
          </Button>
        </div>
      </div>

      <div className="space-y-4 rounded-lg border border-gray-200 bg-white p-4 text-sm text-gray-600 print:hidden dark:border-gray-700 dark:bg-gray-900 dark:text-gray-400">
        <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
          <div role="group" aria-label="Period" className="grid grid-cols-4 gap-1 rounded-lg bg-gray-100 p-1 dark:bg-gray-800">
            {PERIODS.map((option) => (
              <button
                key={option}
                type="button"
                aria-pressed={period === option}
                onClick={() => setFilters({ period: option, from: option === 'custom' ? range.start : '', to: option === 'custom' ? range.end : '' })}
                className={`rounded-md py-2 font-medium sm:px-3 ${period === option ? 'bg-yellow-400 text-black' : 'text-gray-600 hover:bg-gray-200 dark:text-gray-300 dark:hover:bg-gray-700'}`}
              >
                {PERIOD_LABELS[option]}
              </button>
            ))}
          </div>
          {period !== 'custom' && (
            <div className="flex items-center justify-between gap-2">
              <Button variant="outline" size="sm" aria-label={`Previous ${period}`} onClick={() => setFilters({ date: stepPeriod(period, date, -1) })}>
                <ChevronLeft className="h-4 w-4" />
              </Button>
              <span className="text-center font-medium text-black dark:text-gray-100">{describeRange(range)}</span>
              <Button variant="outline" size="sm" aria-label={`Next ${period}`} disabled={range.end >= today} onClick={() => setFilters({ date: stepPeriod(period, date, 1) })}>
                <ChevronRight className="h-4 w-4" />
              </Button>
            </div>
          )}
        </div>

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
          <label>
            Branch
            <select value={branch} onChange={(event) => setFilters({ branch: event.target.value })} className={fieldClass}>
              <option value="">All branches</option>
              {branches?.data.map(({ _id, name }) => <option key={_id} value={_id}>{name}</option>)}
            </select>
          </label>
          {period === 'custom' ? (
            <>
              <label>
                From
                <input type="date" value={range.start} max={range.end} onChange={(event) => setFilters({ from: event.target.value })} className={fieldClass} />
              </label>
              <label>
                To
                <input type="date" value={range.end} min={range.start} onChange={(event) => setFilters({ to: event.target.value })} className={fieldClass} />
              </label>
            </>
          ) : (
            <label>
              Go to date
              <input type="date" value={date} max={today} onChange={(event) => setFilters({ date: event.target.value })} className={fieldClass} />
            </label>
          )}
        </div>

        <fieldset>
          <legend>Show</legend>
          <div className="mt-1 flex flex-wrap gap-x-5 gap-y-2">
            {SECTIONS.map(([key, label]) => (
              <label key={key} className="flex items-center gap-2 py-1 text-black dark:text-gray-100">
                <input type="checkbox" checked={shown[key]} onChange={(event) => toggleSection(key, event.target.checked)} className="h-5 w-5 accent-yellow-400" />
                {label}
              </label>
            ))}
          </div>
        </fieldset>
      </div>

      {error && <Alert variant="error">{apiErrorMessage(error, 'The report did not load.')}</Alert>}
      {isLoading && <div className="flex justify-center py-12"><Spinner size="lg" /></div>}

      {report && (
        <>
          <section className="space-y-3 rounded-lg border border-gray-200 bg-white p-4 dark:border-gray-700 dark:bg-gray-900">
            <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
              <Headline label="Net sales" value={formatCurrency(report.totals.net)} />
              <Headline label="Items sold" value={report.totals.units.toLocaleString('en-PH')} />
              <Headline label="Orders" value={report.totals.orders.toLocaleString('en-PH')} />
              {shown.profit && <Headline label="Profit" value={formatCurrency(report.totals.profit)} />}
            </div>
            <div className="space-y-1 text-sm text-gray-600 dark:text-gray-400">
              {previous && (
                <p>Before that, {describeRange(before)}: {formatCurrency(previous.totals.net)}, {count(previous.totals.units, 'item')}</p>
              )}
              <p>Sales are orders completed and paid. Refunds are taken off on the day the money went back. Parts sales only, no service jobs.</p>
              {shown.profit && (
                <p>
                  Profit is net sales less VAT and item cost, before rent, salaries and other expenses.
                  {report.totals.unitsWithoutCost > 0 &&
                    ` ${count(report.totals.unitsWithoutCost, 'item')} sold had no cost on record and counted as ₱0, so profit looks higher than it is.`}
                  {report.totals.profitUnknown !== 0 &&
                    ` ${formatCurrency(report.totals.profitUnknown)} from parts not in the list is left out, because nobody knows what they cost.`}
                </p>
              )}
              <p>As of {formatDateTime(new Date(dataUpdatedAt).toISOString())}</p>
            </div>
          </section>

          <ReportTable
            title="By branch"
            rows={report.branches}
            rowKey={(row) => row._id ?? row.name}
            heading={{
              label: 'Branch',
              value: (row) => branch ? row.name : (
                <button type="button" onClick={() => setFilters({ branch: row._id ?? '' }, 'push')} className="min-h-9 text-left underline print:min-h-0 print:no-underline">
                  {row.name}
                </button>
              ),
            }}
            columns={allColumns}
            empty="No branches yet."
          />

          {OUTSIDE.map(({ key, title, note }) => shown[key] && (
            <ReportTable<OutsideFigures>
              key={key}
              title={title}
              note={`Not part of sales. ${note}`}
              rows={report[key].orders > 0 ? [report[key]] : []}
              rowKey={() => key}
              heading={{ label: 'Orders', value: (row) => count(row.orders, 'order') }}
              columns={[
                { label: 'Items', value: (row) => row.units.toLocaleString('en-PH') },
                { label: 'Amount', value: (row) => formatCurrency(row.amount) },
                ...(key === 'cancelled' ? [] : [{ label: 'Still owed', value: (row: OutsideFigures) => formatCurrency(row.owed) }]),
              ]}
              empty="None in this period."
            />
          ))}

          {range.start !== range.end && (
            <ReportTable title="By day" note="Days with no sales or refunds are left out." rows={report.days.filter((day) => day.orders > 0 || day.units !== 0)} rowKey={(row) => row.date} heading={{ label: 'Day', value: (row) => describeDay(row.date) }} columns={allColumns} empty="No sales in this period." limit={31} />
          )}
          {shown.items && (
            <ReportTable title="Items sold" note="Most sold first, less items returned." rows={report.products} rowKey={(row) => row._id ?? row.name} heading={named('Item')} columns={[items, ...money, ...profit]} empty="No items sold in this period." />
          )}
          {report.unlistedParts.length > 0 && (
            <ReportTable title="Parts not in the list" note="Already counted in the totals above." rows={report.unlistedParts} rowKey={(row) => row._id ?? row.name} heading={named('Branch')} columns={allColumns} empty="" />
          )}
          {shown.staff && (
            <ReportTable title="By staff" note="Under the person who made the sale, refunds included." rows={report.staff} rowKey={(row) => row._id ?? row.name} heading={named('Person')} columns={allColumns} empty="No sales in this period." />
          )}
          {shown.methods && (
            <ReportTable
              title="By payment method"
              rows={report.methods}
              rowKey={(row) => row.name}
              heading={{ label: 'Method', value: (row) => getPaymentMethodLabel(row.name as PaymentMethod) }}
              columns={allColumns}
              empty="No sales in this period."
            />
          )}
          <ReportTable
            title="Orders"
            note={report.ordersNotListed > 0 ? `The newest ${report.orders.length} are listed. The totals cover all of them.` : undefined}
            rows={listedOrders}
            rowKey={(row) => `${row._id}-${row.kind}-${row.at}`}
            heading={{ label: 'Order', value: (row) => <Link href={`/sales/${row._id}`} className="underline print:no-underline">{row.orderNumber}</Link> }}
            columns={[
              { label: 'Type', value: (row) => KIND_LABELS[row.kind] },
              { label: 'Date', value: (row) => formatDateTime(row.at) },
              { label: 'Branch', value: (row) => row.branch },
              { label: 'Items', value: (row) => row.units.toLocaleString('en-PH') },
              { label: 'Amount', value: (row) => formatCurrency(row.amount) },
            ]}
            empty="No orders in this period."
          />
        </>
      )}
    </div>
  );
}

/** Admin report of sales per branch by day, week, month or chosen dates. The boundary is required by `useSearchParams`. */
export default function ReportsPage() {
  return (
    <Suspense fallback={<div className="flex justify-center py-12"><Spinner size="lg" /></div>}>
      <ReportsPageContent />
    </Suspense>
  );
}
