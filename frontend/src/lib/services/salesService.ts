import apiClient from '@/lib/apiClient';
import type { ApiResponse, PaginatedResponse } from '@/types/api';
import type {
  SalesOrder,
  SalesStats,
  CreateSalesOrderPayload,
  UpdateOrderStatusPayload,
  UpdatePaymentPayload,
  SalesOrderListParams,
  RefundOrderPayload,
  ReviewRefundPayload,
  VoidOrderPayload,
} from '@/types/sales';

/**
 * Sales service
 * Handles all sales order related API calls
 */
export const salesService = {
  /**
   * Get all sales orders with optional filters
   * @param params - Filter parameters
   */
  async getAll(params: SalesOrderListParams = {}): Promise<PaginatedResponse<SalesOrder>> {
    const { data } = await apiClient.get<ApiResponse<SalesOrder[]>>('/sales', {
      params,
    });

    return {
      data: data.data ?? [],
      pagination: data.pagination,
    };
  },

  /**
   * Get a single sales order by ID
   * @param id - Order ID
   */
  async getById(id: string): Promise<SalesOrder> {
    const { data } = await apiClient.get<ApiResponse<SalesOrder>>(`/sales/${id}`);

    if (!data.success || !data.data) {
      throw new Error(data.message ?? 'Failed to fetch sales order');
    }

    return data.data;
  },

  /**
   * Get sales orders by branch
   * @param branchId - Branch ID
   * @param params - Optional filter parameters
   */
  async getByBranch(
    branchId: string,
    params: Omit<SalesOrderListParams, 'branch'> = {}
  ): Promise<PaginatedResponse<SalesOrder>> {
    const { data } = await apiClient.get<ApiResponse<SalesOrder[]>>(
      `/sales/branch/${branchId}`,
      { params }
    );

    return {
      data: data.data ?? [],
      pagination: data.pagination,
    };
  },

  /**
   * Get sales statistics
   * @param params - Optional params like branch filter
   */
  async getStats(params?: { branch?: string }): Promise<SalesStats> {
    const { data } = await apiClient.get<ApiResponse<SalesStats>>('/sales/stats', { params });

    if (!data.success || !data.data) {
      throw new Error(data.message ?? 'Failed to fetch sales stats');
    }

    return data.data;
  },

  /**
   * Create a new sales order
   * @param payload - Order data
   */
  async create(payload: CreateSalesOrderPayload): Promise<SalesOrder> {
    const { data } = await apiClient.post<ApiResponse<SalesOrder>>('/sales', payload);

    if (!data.success || !data.data) {
      throw new Error(data.message ?? 'Failed to create sales order');
    }

    return data.data;
  },

  /**
   * Update order status
   * @param id - Order ID
   * @param payload - Status update data
   */
  async updateStatus(id: string, payload: UpdateOrderStatusPayload): Promise<SalesOrder> {
    const { data } = await apiClient.put<ApiResponse<SalesOrder>>(
      `/sales/${id}/status`,
      payload
    );

    if (!data.success || !data.data) {
      throw new Error(data.message ?? 'Failed to update order status');
    }

    return data.data;
  },

  /**
   * Update payment information
   * @param id - Order ID
   * @param payload - Payment update data
   */
  async updatePayment(id: string, payload: UpdatePaymentPayload): Promise<SalesOrder> {
    const { data } = await apiClient.put<ApiResponse<SalesOrder>>(
      `/sales/${id}/payment`,
      payload
    );

    if (!data.success || !data.data) {
      throw new Error(data.message ?? 'Failed to update payment');
    }

    return data.data;
  },

  /**
   * Refund some or all of a completed, paid order. An admin's is recorded at
   * once; anyone else's is a request that waits for one. The server computes
   * the amount and returns the updated order.
   */
  async refund(
    id: string,
    payload: RefundOrderPayload
  ): Promise<{ order: SalesOrder }> {
    const { data } = await apiClient.post<ApiResponse<{ order: SalesOrder }>>(
      `/sales/${id}/refunds`,
      payload
    );

    if (!data.success || !data.data) {
      throw new Error(data.message ?? 'Failed to record refund');
    }

    return data.data;
  },

  /** Approve or reject a refund a salesperson asked for. Admins only. */
  async reviewRefund(id: string, requestId: string, payload: ReviewRefundPayload): Promise<SalesOrder> {
    const { data } = await apiClient.post<ApiResponse<SalesOrder>>(
      `/sales/${id}/refund-requests/${requestId}/review`,
      payload
    );
    if (!data.data) throw new Error(data.message ?? 'The decision was not saved.');
    return data.data;
  },

  /** Void units, or the whole order, before it is completed and paid. */
  async voidOrder(id: string, payload: VoidOrderPayload): Promise<SalesOrder> {
    const { data } = await apiClient.post<ApiResponse<SalesOrder>>(`/sales/${id}/voids`, payload);

    if (!data.success || !data.data) {
      throw new Error(data.message ?? 'Failed to record void');
    }

    return data.data;
  },

  /**
   * Cancel a sales order
   * @param id - Order ID
   */
  async cancel(id: string): Promise<void> {
    const { data } = await apiClient.delete<ApiResponse<null>>(`/sales/${id}`);

    if (!data.success) {
      throw new Error(data.message ?? 'Failed to cancel order');
    }
  },

  /**
   * Get invoice data for an order
   * @param id - Order ID
   */
  async getInvoice(id: string): Promise<SalesOrder> {
    const { data } = await apiClient.get<ApiResponse<SalesOrder>>(`/sales/${id}/invoice`);

    if (!data.success || !data.data) {
      throw new Error(data.message ?? 'Failed to fetch invoice');
    }

    return data.data;
  },
};
