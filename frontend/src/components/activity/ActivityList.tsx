import React from 'react';
import Link from 'next/link';
import { Badge } from '@/components/ui/Badge';
import { ACTIVITY_ACTION_LABELS, ACTIVITY_ENTITY_LABELS, type ActivityEntry } from '@/types/activity';
import { formatCurrency, formatDateTime } from '@/types/service';

/** Records with a page of their own. */
const PAGES: Record<string, string> = {
  SalesOrder: '/sales',
  ServiceOrder: '/services',
  Product: '/products',
  Branch: '/branches',
};

const METHODS: Record<string, string> = {
  cash: 'cash',
  card: 'card',
  gcash: 'GCash',
  paymaya: 'PayMaya',
  'bank-transfer': 'bank transfer',
};

/** The money line in one sentence, e.g. "₱150.00 received in cash". */
export function describePayment({ amount, method = '', methodBefore }: NonNullable<ActivityEntry['payment']>): string {
  const by = METHODS[method] ?? method;
  const moved = methodBefore ? `Moved from ${METHODS[methodBefore] ?? methodBefore} to ${by}` : '';
  if (amount === 0) return moved || 'No money moved';
  const money = `${formatCurrency(Math.abs(amount))} ${amount > 0 ? 'received' : 'taken back out'} in ${by}`;
  return moved ? `${moved}. ${money}` : money;
}

interface ActivityListProps {
  entries: ActivityEntry[];
  /** On a record's own page, where naming that record on every row says nothing. */
  hideRecord?: boolean;
}

/** Who did what and when, with old and new values. */
export const ActivityList: React.FC<ActivityListProps> = ({ entries, hideRecord = false }) => (
  <ul className="divide-y divide-gray-200 dark:divide-gray-700">
    {entries.map((entry) => {
      const page = PAGES[entry.entity];
      const details = [entry.actor.role, hideRecord ? '' : entry.branch?.name, formatDateTime(entry.createdAt)];
      return (
        <li key={entry._id} className="space-y-2 p-4 wrap-anywhere">
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
            <Badge variant={['refund', 'void', 'login_failed'].includes(entry.action) ? 'error' : 'secondary'} size="sm">
              {ACTIVITY_ACTION_LABELS[entry.action]}
            </Badge>
            {!hideRecord && (
              <span className="min-w-0 text-sm text-gray-600 dark:text-gray-400">
                {ACTIVITY_ENTITY_LABELS[entry.entity] ?? entry.entity}{' '}
                {page ? (
                  <Link href={`${page}/${entry.entityId}`} className="font-medium text-black dark:text-gray-100 underline">
                    {entry.label}
                  </Link>
                ) : (
                  <span className="font-medium text-black dark:text-gray-100">{entry.label}</span>
                )}
              </span>
            )}
          </div>

          <p className="text-sm text-gray-600 dark:text-gray-400">
            <span className="font-medium text-black dark:text-gray-100">{entry.actor.name}</span>
            {', '}
            {details.filter(Boolean).join(', ')}
          </p>

          {entry.payment && (
            <p className="text-sm font-medium text-black dark:text-gray-100">{describePayment(entry.payment)}</p>
          )}
          {entry.note && <p className="text-sm text-gray-700 dark:text-gray-300">Note: {entry.note}</p>}

          {entry.changes.length > 0 && (
            <dl className="space-y-1 text-sm">
              {entry.changes.map(({ field, from, to }) => (
                <div key={field}>
                  <dt className="inline text-gray-500">{field}: </dt>
                  <dd className="inline text-gray-900 dark:text-gray-100">
                    {entry.action === 'created' ? to : `${from || 'empty'} to ${to || 'empty'}`}
                  </dd>
                </div>
              ))}
            </dl>
          )}
        </li>
      );
    })}
  </ul>
);

export default ActivityList;
