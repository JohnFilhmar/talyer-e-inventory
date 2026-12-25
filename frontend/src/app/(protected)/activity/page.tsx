'use client';

import React, { Suspense } from 'react';
import { History } from 'lucide-react';
import { ActivityList } from '@/components/activity';
import { Alert } from '@/components/ui/Alert';
import { Button } from '@/components/ui/Button';
import { Pagination } from '@/components/ui/Pagination';
import { Spinner } from '@/components/ui/Spinner';
import { useActivity } from '@/hooks/useActivity';
import { useBranches } from '@/hooks/useBranches';
import { useUrlFilters } from '@/hooks/useUrlFilters';
import { useUsers } from '@/hooks/useUsers';
import { apiErrorMessage } from '@/lib/apiErrorMessage';
import { ACTIVITY_ACTION_LABELS, type ActivityAction } from '@/types/activity';

const FILTER_DEFAULTS = { user: '', branch: '', action: '', from: '', to: '', page: 1 };

/** Not an action of its own: every entry that moved money, a paid sale included. */
const MONEY = 'money';

const fieldClass =
  'mt-1 w-full rounded-lg border border-gray-300 bg-white px-3 py-2 text-black focus:border-transparent focus:outline-none focus:ring-2 focus:ring-yellow-400 dark:border-gray-600 dark:bg-gray-800 dark:text-gray-100';

function ActivityPageContent() {
  const { filters, setFilters, resetFilters } = useUrlFilters(FILTER_DEFAULTS);
  const { user, branch, action, from, to, page } = filters;

  const { data, isLoading, error, isFetching, refetch } = useActivity({
    user: user || undefined,
    branch: branch || undefined,
    action: action in ACTIVITY_ACTION_LABELS ? (action as ActivityAction) : undefined,
    money: action === MONEY ? 'true' : undefined,
    startDate: from || undefined,
    endDate: to || undefined,
    page,
    limit: 25,
  });
  // ponytail: first 100 accounts, the server's page cap; make this a search box if the shop outgrows it.
  const { data: people } = useUsers({ limit: 100, sortBy: 'name', sortOrder: 'asc' });
  const { data: branches } = useBranches();

  const entries = data?.data ?? [];
  const isFiltered = Boolean(user || branch || action || from || to);

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex items-center gap-3">
          <div className="rounded-lg bg-yellow-100 p-2 dark:bg-yellow-900/30">
            <History className="h-6 w-6 text-yellow-700 dark:text-yellow-400" />
          </div>
          <div>
            <h1 className="text-2xl font-bold text-gray-900 dark:text-gray-100">Activity</h1>
            <p className="text-sm text-gray-500 dark:text-gray-400">Who did what, and when. Entries cannot be edited or deleted.</p>
          </div>
        </div>
        <Button variant="secondary" onClick={() => refetch()} isLoading={isFetching}>
          Refresh
        </Button>
      </div>

      <div className="grid grid-cols-1 gap-4 rounded-lg border border-gray-200 bg-white p-4 text-sm text-gray-600 sm:grid-cols-2 lg:grid-cols-5 dark:border-gray-700 dark:bg-gray-900 dark:text-gray-400">
        <label>
          Person
          <select value={user} onChange={(event) => setFilters({ user: event.target.value })} className={fieldClass}>
            <option value="">Everyone</option>
            {people?.users.filter(({ role }) => role !== 'customer').map(({ _id, name }) => (
              <option key={_id} value={_id}>{name}</option>
            ))}
          </select>
        </label>
        <label>
          Action
          <select value={action} onChange={(event) => setFilters({ action: event.target.value })} className={fieldClass}>
            <option value="">Everything</option>
            <option value={MONEY}>All money in and out</option>
            {Object.entries(ACTIVITY_ACTION_LABELS).map(([value, label]) => (
              <option key={value} value={value}>{label}</option>
            ))}
          </select>
        </label>
        <label>
          Branch
          <select value={branch} onChange={(event) => setFilters({ branch: event.target.value })} className={fieldClass}>
            <option value="">All branches</option>
            {branches?.data.map(({ _id, name }) => (
              <option key={_id} value={_id}>{name}</option>
            ))}
          </select>
        </label>
        <label>
          From
          <input type="date" value={from} max={to || undefined} onChange={(event) => setFilters({ from: event.target.value })} className={fieldClass} />
        </label>
        <label>
          To
          <input type="date" value={to} min={from || undefined} onChange={(event) => setFilters({ to: event.target.value })} className={fieldClass} />
        </label>
        {isFiltered && (
          <div className="sm:col-span-2 lg:col-span-5">
            <Button variant="outline" size="sm" onClick={resetFilters}>Clear filters</Button>
          </div>
        )}
      </div>

      {error && <Alert variant="error">{apiErrorMessage(error, 'The activity log did not load.')}</Alert>}

      {isLoading ? (
        <div className="flex justify-center py-12"><Spinner size="lg" /></div>
      ) : entries.length > 0 ? (
        <div className="rounded-lg border border-gray-200 bg-white dark:border-gray-700 dark:bg-gray-900">
          <ActivityList entries={entries} />
        </div>
      ) : !error && (
        <p className="rounded-lg border border-gray-200 bg-white p-8 text-center text-gray-500 dark:border-gray-700 dark:bg-gray-900">
          {isFiltered ? 'Nothing matches these filters.' : 'Nothing recorded yet. New activity appears here as people work.'}
        </p>
      )}

      {data?.pagination && (
        <Pagination {...data.pagination} label="entries" onPageChange={(next) => setFilters({ page: next }, 'push')} />
      )}
    </div>
  );
}

/** Admin page over the activity log. The boundary is required by `useSearchParams`. */
export default function ActivityPage() {
  return (
    <Suspense fallback={<div className="flex justify-center py-12"><Spinner size="lg" /></div>}>
      <ActivityPageContent />
    </Suspense>
  );
}
