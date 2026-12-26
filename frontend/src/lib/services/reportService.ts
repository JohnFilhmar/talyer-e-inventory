import apiClient from '@/lib/apiClient';
import type { ApiResponse } from '@/types/api';
import type { SalesReport, SalesReportParams } from '@/types/report';

/** Reports. Admins only: they hold cost and profit. */
export const reportService = {
  /** Sales, items and profit of a period, for all branches or one. */
  async getSales(params: SalesReportParams): Promise<SalesReport> {
    const { data } = await apiClient.get<ApiResponse<SalesReport>>('/reports/sales', { params });
    if (!data.data) throw new Error(data.message ?? 'The report did not load.');
    return data.data;
  },
};
