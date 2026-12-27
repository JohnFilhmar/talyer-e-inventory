'use client';

import React, { Suspense, useState } from 'react';
import { PackageSearch } from 'lucide-react';
import { KindDetailModal, PartDecisionModal, PartDetailModal, PartFormModal, PartPhoto } from '@/components/parts';
import { Alert } from '@/components/ui/Alert';
import { Button } from '@/components/ui/Button';
import { Pagination } from '@/components/ui/Pagination';
import { Spinner } from '@/components/ui/Spinner';
import { useAuth } from '@/hooks/useAuth';
import { useBranches } from '@/hooks/useBranches';
import { usePartKinds, usePartPieces } from '@/hooks/useParts';
import { useUrlFilters } from '@/hooks/useUrlFilters';
import { apiErrorMessage } from '@/lib/apiErrorMessage';
import { resolveBranchId } from '@/types/auth';
import { formatCurrency, formatDateTime } from '@/types/service';
import { PART_CONDITION_LABELS, PART_SHAPE_LABELS, PART_STATE_LABELS, priceRangeText, type PartKind, type PartPiece } from '@/types/part';

const TABS = {
  waiting: 'Waiting', for_sale: 'For sale', sold: 'Sold', not_for_sale: 'Not for sale', rejected: 'Rejected', written_off: 'Written off',
  kinds: 'Kinds of parts',
} as const;
type Tab = keyof typeof TABS;

const FILTER_DEFAULTS = { tab: 'waiting' as Tab, branch: '', search: '', page: 1 };
const PARSERS = { tab: (raw: string): Tab => (raw in TABS ? (raw as Tab) : 'waiting') };

const fieldClass =
  'mt-1 w-full rounded-lg border border-gray-300 bg-white px-3 py-2 text-base text-black focus:outline-none focus:ring-2 focus:ring-yellow-400 dark:border-gray-600 dark:bg-gray-800 dark:text-gray-100';
const cardClass =
  'flex w-full gap-3 rounded-lg border border-gray-200 bg-white p-3 text-left text-sm hover:border-black focus:outline-none focus:ring-2 focus:ring-yellow-400 dark:border-gray-700 dark:bg-gray-900';
const quiet = 'text-gray-600 dark:text-gray-400';

const PieceCard: React.FC<{ piece: PartPiece; toDecide: boolean; onOpen: () => void }> = ({ piece, toDecide, onOpen }) => (
  <button type="button" onClick={onOpen} className={cardClass}>
    <PartPhoto url={piece.photo} alt="" className="h-24 w-24" />
    <span className="min-w-0 flex-1 space-y-0.5 text-gray-900 wrap-anywhere dark:text-gray-100">
      <strong className="block text-base">{piece.number}</strong>
      <span className="block">{piece.description}</span>
      <span className={`block ${quiet}`}>{PART_CONDITION_LABELS[piece.condition]}, {piece.branch.name}</span>
      {piece.sellingPrice !== undefined
        ? <span className="block font-semibold">{formatCurrency(piece.sellingPrice)}</span>
        : piece.suggestedPrice !== undefined && <span className="block">Suggested {formatCurrency(piece.suggestedPrice)}</span>}
      <span className={`block ${quiet}`}>{piece.sentBy?.name ?? 'Unknown'}, {formatDateTime(piece.createdAt)}</span>
      {piece.state === 'reserved' && <span className="block font-medium">{PART_STATE_LABELS.reserved}</span>}
      {toDecide && <span className="mt-1 inline-block rounded-md bg-yellow-400 px-3 py-1.5 font-medium text-black">Set a price</span>}
    </span>
  </button>
);

const KindCard: React.FC<{ kind: PartKind; onOpen: () => void }> = ({ kind, onOpen }) => (
  <button type="button" onClick={onOpen} className={cardClass}>
    {kind.photos[0] && <PartPhoto url={kind.photos[0]} alt="" className="h-24 w-24" />}
    <span className="min-w-0 flex-1 space-y-0.5 text-gray-900 wrap-anywhere dark:text-gray-100">
      <strong className="block text-base">{kind.name}</strong>
      <span className={`block ${quiet}`}>{PART_SHAPE_LABELS[kind.shape]}, {kind.pieceCount} {kind.pieceCount === 1 ? 'piece' : 'pieces'}</span>
      <span className="block font-semibold">{priceRangeText(kind.priceRange, formatCurrency) ?? 'No price yet'}</span>
      {kind.product && <span className="block">In the catalogue: {kind.product.name}</span>}
      {kind.isSafetyPart && <span className="block font-medium text-red-700 dark:text-red-400">Cannot be sold</span>}
      {kind.possibleDuplicate && <span className="block font-medium">May be the same as {kind.possibleDuplicate.name}</span>}
    </span>
  </button>
);

function PartsPageContent() {
  const { user, isAdmin } = useAuth();
  const { filters, setFilters } = useUrlFilters(FILTER_DEFAULTS, PARSERS);
  const { tab, branch, search, page } = filters;
  const [openPiece, setOpenPiece] = useState<PartPiece | null>(null);
  const [openKindId, setOpenKindId] = useState<string | null>(null);
  const [formOpen, setFormOpen] = useState(false);

  const onKinds = tab === 'kinds';
  const pieces = usePartPieces({ status: tab, branch: branch || undefined, search: search || undefined, page, limit: 24 }, !onKinds);
  const kinds = usePartKinds(search, onKinds);
  const { data: branches } = useBranches();
  const { isLoading, error } = onKinds ? kinds : pieces;
  const isEmpty = onKinds ? !kinds.data?.length : !pieces.data?.data.length;
  const formBranch = isAdmin() ? branch : user?.branch ? resolveBranchId(user.branch) : '';
  const deciding = openPiece?.state === 'waiting' && isAdmin();

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex items-center gap-3">
          <div className="rounded-lg bg-yellow-100 p-2 dark:bg-yellow-900/30"><PackageSearch className="h-6 w-6 text-yellow-700 dark:text-yellow-400" /></div>
          <div>
            <h1 className="text-2xl font-bold text-gray-900 dark:text-gray-100">Parts not in list</h1>
            <p className={`text-sm ${quiet}`}>Usable parts nobody can find in the catalogue, and what we know about them.</p>
          </div>
        </div>
        {!onKinds && <div>
          <Button disabled={!formBranch} onClick={() => setFormOpen(true)} className="w-full sm:w-auto">Add a part</Button>
          {!formBranch && <p className={`mt-1 text-sm ${quiet}`}>Choose a branch below first</p>}
        </div>}
      </div>

      <div className="flex flex-wrap gap-2" role="group" aria-label="Show">
        {(Object.entries(TABS) as [Tab, string][]).map(([key, label]) => (
          <button key={key} type="button" aria-pressed={tab === key} onClick={() => setFilters({ tab: key }, 'push')}
            className={`min-h-11 rounded-md border-2 px-3 text-sm font-medium focus:outline-none focus:ring-2 focus:ring-yellow-400 ${
              tab === key ? 'border-black bg-yellow-400 text-black' : 'border-gray-300 bg-white text-gray-900 hover:border-black dark:border-gray-600 dark:bg-gray-800 dark:text-gray-100'}`}>
            {label}
          </button>
        ))}
      </div>

      <div className="grid gap-4 text-sm font-medium text-gray-700 sm:grid-cols-2 dark:text-gray-300">
        <label>
          Search
          <input type="search" value={search} onChange={(event) => setFilters({ search: event.target.value })}
            placeholder={onKinds ? 'Name, tag or note' : 'Number, description or tag'} className={fieldClass} />
        </label>
        {isAdmin() && !onKinds && (
          <label>
            Branch
            <select value={branch} onChange={(event) => setFilters({ branch: event.target.value })} className={fieldClass}>
              <option value="">All branches</option>
              {branches?.data.map(({ _id, name }) => <option key={_id} value={_id}>{name}</option>)}
            </select>
          </label>
        )}
      </div>

      {error && <Alert variant="error">{apiErrorMessage(error, 'The parts did not load.')}</Alert>}
      {isLoading ? <div className="flex justify-center py-12"><Spinner size="lg" /></div> : !error && (
        <>
          <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
            {onKinds
              ? kinds.data?.map((kind) => <KindCard key={kind._id} kind={kind} onOpen={() => setOpenKindId(kind._id)} />)
              : pieces.data?.data.map((piece) => (
                <PieceCard key={piece._id} piece={piece} toDecide={piece.state === 'waiting' && isAdmin()} onOpen={() => setOpenPiece(piece)} />
              ))}
          </div>
          {isEmpty && (
            <p className="rounded-lg border border-gray-200 bg-white p-8 text-center text-gray-600 dark:border-gray-700 dark:bg-gray-900">
              {search ? 'Nothing matches that search.' : { waiting: 'No part is waiting for a price.', kinds: 'No kinds yet. One is added when an admin prices a new part.' }[tab as string] ?? 'Nothing here yet.'}
            </p>
          )}
          {!onKinds && pieces.data?.pagination && (
            <Pagination {...pieces.data.pagination} label="parts" onPageChange={(next) => setFilters({ page: next }, 'push')} />
          )}
        </>
      )}

      {openPiece && (deciding
        ? <PartDecisionModal piece={openPiece} onClose={() => setOpenPiece(null)} />
        : <PartDetailModal pieceId={openPiece._id} onClose={() => setOpenPiece(null)} />)}
      {openKindId && <KindDetailModal kindId={openKindId} onClose={() => setOpenKindId(null)} />}
      {formOpen && formBranch && <PartFormModal branchId={formBranch} onClose={() => setFormOpen(false)} />}
    </div>
  );
}

/** Parts that are not in the catalogue. The boundary is required by `useSearchParams`. */
export default function PartsPage() {
  return (
    <Suspense fallback={<div className="flex justify-center py-12"><Spinner size="lg" /></div>}>
      <PartsPageContent />
    </Suspense>
  );
}
