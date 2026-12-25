import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { activityService } from '@/lib/services/activityService';
import type { ActivityEntry, ActivityListParams } from '@/types/activity';
import type { PaginatedResponse } from '@/types/api';

/**
 * What people did, newest first.
 *
 * @param params - Filters and page.
 * @param version - Changes when the record being viewed does, so its history
 *   reloads after a payment without every mutation knowing about this list.
 */
export function useActivity(params: ActivityListParams, version = '') {
  return useQuery<PaginatedResponse<ActivityEntry>, Error>({
    queryKey: ['activity', params, version],
    queryFn: () => activityService.getAll(params),
    placeholderData: keepPreviousData,
  });
}
