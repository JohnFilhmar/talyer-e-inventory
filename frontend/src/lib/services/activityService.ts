import apiClient from '@/lib/apiClient';
import type { ActivityEntry, ActivityListParams } from '@/types/activity';
import type { ApiResponse, PaginatedResponse } from '@/types/api';

/** The activity log. Read only: the API has no way to write, edit or delete an entry. */
export const activityService = {
  /** Entries newest first. Admins only. */
  async getAll(params: ActivityListParams = {}): Promise<PaginatedResponse<ActivityEntry>> {
    const { data } = await apiClient.get<ApiResponse<ActivityEntry[]>>('/activity', { params });
    return { data: data.data ?? [], pagination: data.pagination };
  },
};
