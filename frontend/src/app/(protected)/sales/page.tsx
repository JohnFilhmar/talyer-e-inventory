'use client';

import React, { Suspense, useEffect, useMemo, useCallback } from 'react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { ShoppingCart, Plus, RefreshCw } from 'lucide-react';
import { useAuth } from '@/hooks/useAuth';
import { useBranches } from '@/hooks/useBranches';
import { useSalesOrders, useSalesStats } from '@/hooks/useSales';
import { useUrlFilters } from '@/hooks/useUrlFilters';
import { useSalesListStore } from '@/stores/salesListStore';
import { Button } from '@/components/ui/Button';
import { Spinner } from '@/components/ui/Spinner';
import { Alert } from '@/components/ui/Alert';
import {
  PendingRefundsNotice,
  SalesStatsCards,
  SalesFilters,
  SalesOrderTable,
} from '@/components/sales';
import { PendingPartsNotice } from '@/components/parts';
import {
  ORDER_STATUS_OPTIONS,
  PAYMENT_STATUS_OPTIONS,
  type OrderStatus,
  type PaymentStatus,
  type SalesOrderFilters,
} from '@/types/sales';
import { resolveBranchId } from '@/types/auth';

/** Rows per page. */
const PAGE_SIZE = 20;

interface SalesUrlFilters extends Record<string, unknown> {
  search: string;
  branch: string;
  status: OrderStatus | '';
  paymentStatus: PaymentStatus | '';
  refundRequest: 'pending' | '';
  startDate: string;
  endDate: string;
  sortBy: string;
  sortOrder: 'asc' | 'desc';
  page: number;
}

const SALES_FILTER_DEFAULTS: SalesUrlFilters = {
  search: '',
  branch: '',
  status: '',
  paymentStatus: '',
  refundRequest: '',
  startDate: '',
  endDate: '',
  sortBy: 'createdAt',
  sortOrder: 'desc',
  page: 1,
};

/** Must stay a subset of SALES_SORT_FIELDS in the backend's salesController.js. */
const SORT_FIELDS = ['createdAt', 'orderNumber', 'customer.name', 'total', 'status'];

const dateOrBlank = (raw: string) => (/^\d{4}-\d{2}-\d{2}$/.test(raw) ? raw : '');

/** A hand-edited URL value the API would refuse reads as its default instead. */
const SALES_FILTER_PARSERS = {
  // The API refuses a longer search.
  search: (raw: string) => raw.slice(0, 100),
  branch: (raw: string) => (/^[0-9a-fA-F]{24}$/.test(raw) ? raw : ''),
  status: (raw: string) => ORDER_STATUS_OPTIONS.find((option) => option.value === raw)?.value ?? '',
  paymentStatus: (raw: string) => PAYMENT_STATUS_OPTIONS.find((option) => option.value === raw)?.value ?? '',
  refundRequest: (raw: string) => (raw === 'pending' ? raw : ''),
  startDate: dateOrBlank,
  endDate: dateOrBlank,
  sortBy: (raw: string) => (SORT_FIELDS.includes(raw) ? raw : 'createdAt'),
  sortOrder: (raw: string): 'asc' | 'desc' => (raw === 'asc' ? 'asc' : 'desc'),
  page: (raw: string) => Math.max(1, Number.parseInt(raw, 10) || 1),
};

/**
 * Sales orders across branches, with search, filters, sorting and paging. The
 * filters live in the URL, so opening an order and going back keeps them.
 */
function SalesPageContent() {
  const { user, isAdmin } = useAuth();
  const showAllBranches = isAdmin();

  const { filters: view, setFilters, resetFilters } = useUrlFilters(
    SALES_FILTER_DEFAULTS,
    SALES_FILTER_PARSERS
  );
  const { page } = view;

  // Fetch data
  const { data: branchesData, isLoading: branchesLoading } = useBranches();

  const filters: SalesOrderFilters = useMemo(
    () => ({
      page: view.page,
      limit: PAGE_SIZE,
      sortBy: view.sortBy,
      sortOrder: view.sortOrder,
      search: view.search.trim() || undefined,
      status: view.status || undefined,
      paymentStatus: view.paymentStatus || undefined,
      refundRequest: view.refundRequest || undefined,
      startDate: view.startDate || undefined,
      endDate: view.endDate || undefined,
      branch: view.branch || undefined,
    }),
    [view]
  );
  const hasFilters = Boolean(
    filters.search || filters.status || filters.paymentStatus || filters.refundRequest || filters.startDate || filters.endDate || filters.branch
  );

  // Get user's branch ID if not admin
  const userBranchId = useMemo(() => {
    if (showAllBranches || !user?.branch) return undefined;
    return resolveBranchId(user.branch);
  }, [showAllBranches, user]);

  // Fetch sales orders with appropriate endpoint
  const {
    data: ordersData,
    isLoading: ordersLoading,
    isFetching: ordersFetching,
    error: ordersError,
    refetch: refetchOrders,
  } = useSalesOrders(filters);

  // Fetch sales stats for stats cards
  const { data: statsData, isLoading: statsLoading } = useSalesStats({
    branch: view.branch || userBranchId,
  });

  // Extract branches array from paginated response
  const branches = useMemo(() => {
    if (!branchesData) return [];
    return branchesData.data || [];
  }, [branchesData]);

  // Extract orders and pagination from response
  const orders = useMemo(() => {
    return ordersData?.data || [];
  }, [ordersData]);

  // An order opened from here goes back to this same view and can step through it.
  const query = useSearchParams().toString();
  const rememberList = useSalesListStore((state) => state.rememberList);
  useEffect(() => {
    rememberList(query ? `/sales?${query}` : '/sales', orders.map((order) => order._id));
  }, [query, orders, rememberList]);

  const pagination = ordersData?.pagination;

  const pageCount = pagination ? pagination.pages || Math.ceil(pagination.total / PAGE_SIZE) : 1;

  // Any change but the page itself returns to page one (see useUrlFilters).
  const handleSortChange = useCallback(
    (field: string) => {
      const flipped = view.sortOrder === 'asc' ? 'desc' : 'asc';
      setFilters({ sortBy: field, sortOrder: field === view.sortBy ? flipped : 'desc' }, 'push');
    },
    [view.sortBy, view.sortOrder, setFilters]
  );

  return (
    <div className="p-4 md:p-6 space-y-6">
      {/* Page Header */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div className="flex items-center gap-3">
          <div className="p-2 bg-blue-100 dark:bg-blue-900 rounded-lg">
            <ShoppingCart className="w-6 h-6 text-blue-600 dark:text-blue-400" />
          </div>
          <div>
            <h1 className="text-2xl font-bold text-gray-900 dark:text-gray-100">
              Sales Orders
            </h1>
            <p className="text-sm text-gray-500 dark:text-gray-400">
              Manage and track all sales orders
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <Button
            variant="secondary"
            onClick={() => refetchOrders()}
            disabled={ordersFetching}
          >
            <RefreshCw className={`w-4 h-4 mr-2 ${ordersFetching ? 'animate-spin' : ''}`} />
            Refresh
          </Button>
          <Link href="/sales/new">
            <Button>
              <Plus className="w-4 h-4 mr-2" />
              New Sale
            </Button>
          </Link>
        </div>
      </div>

      {/* Error Alert */}
      {ordersError && (
        <Alert variant="error">
          Failed to load sales orders: {ordersError.message}
        </Alert>
      )}

      {view.refundRequest ? (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-yellow-400 bg-yellow-50 p-4 font-medium text-black">
          Showing only sales with a refund waiting for approval
          <Button variant="outline" size="sm" onClick={() => setFilters({ refundRequest: '' }, 'push')}>Show all sales</Button>
        </div>
      ) : (
        <PendingRefundsNotice />
      )}
      <PendingPartsNotice />

      {/* Stats Cards */}
      <SalesStatsCards
        stats={statsData}
        isLoading={statsLoading}
      />

      {/* Filters */}
      <SalesFilters
        search={view.search}
        onSearchChange={(search) => setFilters({ search })}
        branchId={view.branch}
        onBranchChange={(branch) => setFilters({ branch }, 'push')}
        status={view.status}
        onStatusChange={(status) => setFilters({ status }, 'push')}
        paymentStatus={view.paymentStatus}
        onPaymentStatusChange={(paymentStatus) => setFilters({ paymentStatus }, 'push')}
        startDate={view.startDate}
        endDate={view.endDate}
        onDateRangeChange={(startDate, endDate) => setFilters({ startDate, endDate }, 'push')}
        branches={branches}
        branchesLoading={branchesLoading}
        showBranchFilter={showAllBranches}
        onReset={resetFilters}
      />

      {!ordersLoading && !ordersError && (
        <p className="text-sm text-gray-500 dark:text-gray-400" role="status" aria-live="polite">
          {ordersFetching
            ? 'Searching...'
            : `${pagination?.total ?? orders.length} ${(pagination?.total ?? orders.length) === 1 ? 'order' : 'orders'}${
                filters.search ? ` matching "${filters.search}"` : ''
              }`}
        </p>
      )}

      {/* Orders Table */}
      <SalesOrderTable
        orders={orders}
        isLoading={ordersLoading}
        sortField={view.sortBy}
        sortOrder={view.sortOrder}
        onSortChange={handleSortChange}
        search={filters.search}
        onClearFilters={hasFilters ? resetFilters : undefined}
      />

      {/* Pagination */}
      {pagination && pageCount > 1 && (
        <div className="flex items-center justify-center gap-2 mt-4">
          <Button
            variant="secondary"
            size="sm"
            onClick={() => setFilters({ page: page - 1 }, 'push')}
            disabled={page <= 1}
          >
            Previous
          </Button>
          <span className="text-sm text-gray-600 dark:text-gray-400">
            Page {page} of {pageCount}
          </span>
          <Button
            variant="secondary"
            size="sm"
            onClick={() => setFilters({ page: page + 1 }, 'push')}
            disabled={page >= pageCount}
          >
            Next
          </Button>
        </div>
      )}
    </div>
  );
}

/** `useUrlFilters` reads the query string, which the build requires a Suspense boundary for. */
export default function SalesPage() {
  return (
    <Suspense
      fallback={
        <div className="flex items-center justify-center p-8">
          <Spinner size="lg" />
        </div>
      }
    >
      <SalesPageContent />
    </Suspense>
  );
}
