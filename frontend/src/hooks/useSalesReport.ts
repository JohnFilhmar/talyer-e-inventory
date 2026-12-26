import { useQuery } from '@tanstack/react-query';
import { salesKeys } from '@/hooks/useSales';
import { reportService } from '@/lib/services/reportService';
import type { SalesReport, SalesReportParams } from '@/types/report';

/** A sales report. It sits under the sales statistics, so whatever refreshes those refreshes this. */
export function useSalesReport(params: SalesReportParams) {
  return useQuery<SalesReport, Error>({
    queryKey: [...salesKeys.stats(), 'report', params],
    queryFn: () => reportService.getSales(params),
  });
}
