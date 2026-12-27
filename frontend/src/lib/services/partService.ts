import apiClient from '@/lib/apiClient';
import { downscaleImage } from '@/lib/imageDownscale';
import type { ApiResponse, PaginatedResponse } from '@/types/api';
import type {
  CreatePartPayload, PartClues, PartDecisionPayload, PartKind, PartKindDetail, PartListParams, PartPiece,
  UpdatePartKindPayload, UpdatePartPayload,
} from '@/types/part';

const read = <T>({ data }: { data: ApiResponse<T> }): T => {
  if (data.data === undefined) throw new Error(data.message || 'Nothing came back from the server.');
  return data.data;
};

/** Parts that are not in the catalogue: the pieces, and the kinds they belong to. */
export const partService = {
  async getPieces(params: PartListParams): Promise<PaginatedResponse<PartPiece>> {
    const { data } = await apiClient.get<ApiResponse<PartPiece[]>>('/parts/pieces', { params });
    return { data: data.data ?? [], pagination: data.pagination };
  },
  getPiece: async (id: string) => read(await apiClient.get<ApiResponse<PartPiece>>(`/parts/pieces/${id}`)),
  /** The photo is shrunk first, and gets longer than other calls: the shop is on mobile data. */
  async createPiece(payload: CreatePartPayload, photo: File) {
    const form = new FormData();
    form.append('details', JSON.stringify(payload));
    form.append('image', await downscaleImage(photo));
    return read(await apiClient.post<ApiResponse<PartPiece>>('/parts/pieces', form, {
      headers: { 'Content-Type': 'multipart/form-data' }, timeout: 60_000,
    }));
  },
  decide: async (id: string, payload: PartDecisionPayload) =>
    read(await apiClient.post<ApiResponse<PartPiece>>(`/parts/pieces/${id}/decision`, payload)),
  updatePiece: async (id: string, payload: UpdatePartPayload) =>
    read(await apiClient.patch<ApiResponse<PartPiece>>(`/parts/pieces/${id}`, payload)),
  writeOff: async (id: string, reason: string) =>
    read(await apiClient.post<ApiResponse<PartPiece>>(`/parts/pieces/${id}/write-off`, { reason })),
  addFit: async (id: string, payload: { text: string; motorcycleModel?: string }) =>
    read(await apiClient.post<ApiResponse<PartPiece>>(`/parts/pieces/${id}/fits`, payload)),
  confirmFit: async (id: string, fitId: string) =>
    read(await apiClient.post<ApiResponse<PartPiece>>(`/parts/pieces/${id}/fits/${fitId}/confirm`)),
  getMatches: async (clues: PartClues) => read(await apiClient.post<ApiResponse<PartKind[]>>('/parts/matches', clues)),
  getKinds: async (params: { search?: string }) => read(await apiClient.get<ApiResponse<PartKind[]>>('/parts/kinds', { params })),
  getKind: async (id: string) => read(await apiClient.get<ApiResponse<PartKindDetail>>(`/parts/kinds/${id}`)),
  updateKind: async (id: string, payload: UpdatePartKindPayload) =>
    read(await apiClient.patch<ApiResponse<PartKind>>(`/parts/kinds/${id}`, payload)),
  mergeKind: async (id: string, into: string) =>
    read(await apiClient.post<ApiResponse<PartKind>>(`/parts/kinds/${id}/merge`, { into })),
};
