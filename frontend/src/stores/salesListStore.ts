import { create } from 'zustand';

interface SalesListState {
  /** The sales list as last viewed, filters and page included. */
  listUrl: string;
  /** The orders on that page, in the order they were shown. */
  orderIds: string[];
  /** Remember the list the user is looking at. */
  rememberList: (listUrl: string, orderIds: string[]) => void;
}

/**
 * The sales list the user came from, so an order can go back to it with its
 * filters and step to the previous or next order in it. Kept in memory only:
 * after a reload an order goes back to the plain list.
 */
export const useSalesListStore = create<SalesListState>((set) => ({
  listUrl: '/sales',
  orderIds: [],
  rememberList: (listUrl, orderIds) => set({ listUrl, orderIds }),
}));
