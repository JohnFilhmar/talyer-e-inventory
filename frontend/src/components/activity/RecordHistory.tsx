'use client';

import React from 'react';
import { ActivityList } from './ActivityList';
import { Alert } from '@/components/ui/Alert';
import { Button } from '@/components/ui/Button';
import { Spinner } from '@/components/ui/Spinner';
import { useActivity } from '@/hooks/useActivity';
import { apiErrorMessage } from '@/lib/apiErrorMessage';

interface RecordHistoryProps {
  recordId: string;
  /** The record's `updatedAt`, so the list reloads when the record changes. */
  version: string;
}

/** Payments and changes on one sale or job. Render it for admins only: the API refuses anyone else. */
export const RecordHistory: React.FC<RecordHistoryProps> = ({ recordId, version }) => {
  const [limit, setLimit] = React.useState(10);
  const { data, isLoading, error } = useActivity({ entity_id: recordId, limit }, version);
  const entries = data?.data ?? [];

  return (
    <section className="rounded-lg border border-gray-200 bg-white dark:border-gray-700 dark:bg-gray-900">
      <h3 className="p-4 pb-0 text-lg font-semibold text-gray-900 dark:text-gray-100">Payment and change history</h3>
      {isLoading && <div className="flex justify-center p-4"><Spinner size="sm" /></div>}
      {error && <div className="p-4"><Alert variant="error">{apiErrorMessage(error, 'The history did not load.')}</Alert></div>}
      {data && entries.length === 0 && (
        <p className="p-4 text-sm text-gray-500">Nothing recorded yet. Changes made before the activity log started are not listed.</p>
      )}
      <ActivityList entries={entries} hideRecord />
      {(data?.pagination?.total ?? 0) > entries.length && limit < 100 && (
        <div className="p-4 pt-0">
          <Button variant="outline" size="sm" onClick={() => setLimit(100)}>Show all</Button>
        </div>
      )}
    </section>
  );
};

export default RecordHistory;
