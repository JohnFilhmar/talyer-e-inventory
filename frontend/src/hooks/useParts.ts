import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { partService } from '@/lib/services/partService';
import type { PaginatedResponse } from '@/types/api';
import type {
  CreatePartPayload, PartClues, PartDecisionPayload, PartKind, PartListParams, PartPiece, UpdatePartKindPayload, UpdatePartPayload,
} from '@/types/part';

const partKeys = { all: ['parts'] as const, pieces: ['parts', 'pieces'] as const, kinds: ['parts', 'kinds'] as const };

/** Read again whenever the screen is opened or returned to: someone may be waiting on an answer. */
const FRESH = { staleTime: 0, refetchOnWindowFocus: true, refetchOnMount: 'always' } as const;

/** Parts not in the list, for one branch or all. */
export function usePartPieces(params: PartListParams, enabled = true) {
  return useQuery<PaginatedResponse<PartPiece>, Error>({
    queryKey: [...partKeys.pieces, params], queryFn: () => partService.getPieces(params),
    placeholderData: keepPreviousData, enabled, ...FRESH,
  });
}

export function usePartPiece(id: string) {
  return useQuery<PartPiece, Error>({ queryKey: [...partKeys.pieces, id], queryFn: () => partService.getPiece(id), ...FRESH });
}

/** Kinds that may be the part being described. Null until its shape is known. */
export function usePartMatches(clues: PartClues | null) {
  return useQuery<PartKind[], Error>({
    queryKey: [...partKeys.kinds, 'matches', clues],
    queryFn: () => (clues ? partService.getMatches(clues) : Promise.resolve([])),
    enabled: clues !== null, placeholderData: keepPreviousData,
  });
}

export function usePartKinds(search: string, enabled = true) {
  return useQuery<PartKind[], Error>({
    queryKey: [...partKeys.kinds, 'list', search], queryFn: () => partService.getKinds({ search: search || undefined }),
    placeholderData: keepPreviousData, enabled,
  });
}

export function usePartKind(id: string) {
  return useQuery({ queryKey: [...partKeys.kinds, id], queryFn: () => partService.getKind(id) });
}

/** Every change to a part can move its list, its kind and the counts shown elsewhere. */
function usePartMutation<Input, Output>(mutationFn: (input: Input) => Promise<Output>) {
  const queryClient = useQueryClient();
  return useMutation<Output, Error, Input>({
    mutationFn, onSuccess: () => queryClient.invalidateQueries({ queryKey: partKeys.all }),
  });
}

export const useCreatePart = () =>
  usePartMutation(({ payload, photo }: { payload: CreatePartPayload; photo: File }) => partService.createPiece(payload, photo));
export const useDecidePart = (id: string) => usePartMutation((payload: PartDecisionPayload) => partService.decide(id, payload));
export const useUpdatePart = (id: string) => usePartMutation((payload: UpdatePartPayload) => partService.updatePiece(id, payload));
export const useWriteOffPart = (id: string) => usePartMutation((reason: string) => partService.writeOff(id, reason));
export const useAddPartFit = (id: string) =>
  usePartMutation((payload: { text: string; motorcycleModel?: string }) => partService.addFit(id, payload));
export const useConfirmPartFit = (id: string) => usePartMutation((fitId: string) => partService.confirmFit(id, fitId));
export const useUpdatePartKind = (id: string) => usePartMutation((payload: UpdatePartKindPayload) => partService.updateKind(id, payload));
export const useMergePartKind = (id: string) => usePartMutation((into: string) => partService.mergeKind(id, into));
