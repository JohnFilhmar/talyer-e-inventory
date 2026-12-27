'use client';

import React, { useState } from 'react';
import Link from 'next/link';
import { PartPhoto } from './PartPhoto';
import { RecordHistory } from '@/components/activity';
import { Alert } from '@/components/ui/Alert';
import { Button } from '@/components/ui/Button';
import { Combobox } from '@/components/ui/Combobox';
import { Input } from '@/components/ui/Input';
import { Modal } from '@/components/ui/Modal';
import { Spinner } from '@/components/ui/Spinner';
import { useAuth } from '@/hooks/useAuth';
import { useMergePartKind, usePartKind, usePartKinds, useUpdatePartKind } from '@/hooks/useParts';
import { useProductSearch } from '@/hooks/useProducts';
import { apiErrorMessage } from '@/lib/apiErrorMessage';
import { listOf } from '@/lib/parts/partInput';
import { motorcycleModelLabel } from '@/types/motorcycleModel';
import { formatCurrency } from '@/types/service';
import { PART_SHAPE_LABELS, PART_STATE_LABELS, priceRangeText, type PartKindDetail } from '@/types/part';

const headingClass = 'text-base font-semibold text-black dark:text-gray-100';

/** Finds the catalogue product a kind turned out to be, or starts a new one. */
const ProductLink: React.FC<{ kind: PartKindDetail }> = ({ kind }) => {
  const [search, setSearch] = useState('');
  const { data: found = [] } = useProductSearch(search, 8);
  const update = useUpdatePartKind(kind._id);
  const known = new URLSearchParams([['name', kind.name], ...kind.tags.map((tag) => ['tag', tag])]);

  return (
    <section className="space-y-3">
      <h3 className={headingClass}>Found out what it is?</h3>
      {kind.product ? (
        <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
          <Link href={`/products/${kind.product._id}`} className="py-2 text-black underline wrap-anywhere dark:text-gray-100">{kind.product.name} ({kind.product.sku})</Link>
          <Button size="sm" variant="outline" isLoading={update.isPending} onClick={() => update.mutate({ product: null })}>Remove link</Button>
        </div>
      ) : (
        <>
          <Input label="Link it to a catalogue product" value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Search products" fullWidth />
          {search.trim().length > 1 && found.length > 0 && (
            <ul className="divide-y divide-gray-200 rounded-md border border-gray-200 text-sm dark:divide-gray-700 dark:border-gray-700">
              {found.map((product) => (
                <li key={product._id} className="flex items-center justify-between gap-2 p-2">
                  <span className="min-w-0 wrap-anywhere">{product.name} ({product.sku})</span>
                  <Button size="sm" isLoading={update.isPending} onClick={() => update.mutate({ product: product._id })}>Link</Button>
                </li>
              ))}
            </ul>
          )}
          <Link href={`/products/new?${known}`} className="inline-block py-2 text-sm text-black underline dark:text-gray-100">
            Not in the catalogue? Create the product, then link it here
          </Link>
        </>
      )}
      {update.error && <Alert variant="error">{apiErrorMessage(update.error)}</Alert>}
    </section>
  );
};

const EditKind: React.FC<{ kind: PartKindDetail; onMerged: () => void }> = ({ kind, onMerged }) => {
  const [name, setName] = useState(kind.name);
  const [aliases, setAliases] = useState(kind.aliases.join(', '));
  const [tags, setTags] = useState(kind.tags.join(', '));
  const [notes, setNotes] = useState(kind.notes ?? '');
  const [isSafetyPart, setIsSafetyPart] = useState(kind.isSafetyPart);
  const [into, setInto] = useState('');
  const { data: others = [] } = usePartKinds('');
  const update = useUpdatePartKind(kind._id);
  const merge = useMergePartKind(kind._id);

  return (
    <>
      <section className="space-y-3">
        <h3 className={headingClass}>Details</h3>
        <Input label="Name" value={name} onChange={(event) => setName(event.target.value)} maxLength={150} fullWidth />
        <Input label="Other names" value={aliases} onChange={(event) => setAliases(event.target.value)} helperText="Separate with commas" fullWidth />
        <Input label="Tags" value={tags} onChange={(event) => setTags(event.target.value)} helperText="Separate with commas" fullWidth />
        <label className="block text-sm font-medium text-gray-700 dark:text-gray-300">
          Notes
          <textarea value={notes} onChange={(event) => setNotes(event.target.value)} rows={3} maxLength={2000}
            className="mt-1 w-full rounded-md border border-gray-300 px-3 py-2 text-black focus:outline-none focus:ring-2 focus:ring-yellow-400 dark:border-gray-600 dark:bg-gray-800 dark:text-gray-100" />
        </label>
        <label className="flex min-h-11 items-center gap-3 text-sm text-gray-900 dark:text-gray-100">
          <input type="checkbox" checked={isSafetyPart} onChange={(event) => setIsSafetyPart(event.target.checked)} className="h-5 w-5 accent-yellow-400" />
          For brakes, steering or wheels, so it cannot be sold
        </label>
        {update.error && <Alert variant="error">{apiErrorMessage(update.error)}</Alert>}
        <Button disabled={!name.trim()} isLoading={update.isPending}
          onClick={() => update.mutate({ name: name.trim(), aliases: listOf(aliases), tags: listOf(tags), notes, isSafetyPart })}>Save details</Button>
      </section>
      <section className="space-y-3">
        <h3 className={headingClass}>Is it a duplicate?</h3>
        <Combobox label="Same part as" options={others.filter(({ _id }) => _id !== kind._id).map((other) => ({ value: other._id, label: other.name, group: PART_SHAPE_LABELS[other.shape] }))}
          value={into} onChange={setInto} placeholder="Choose the one to keep" helperText="Its pieces, names and tags move there. This cannot be undone." />
        {merge.error && <Alert variant="error">{apiErrorMessage(merge.error)}</Alert>}
        <Button variant="outline" disabled={!into} isLoading={merge.isPending} onClick={() => merge.mutate(into, { onSuccess: onMerged })}>Merge into it</Button>
      </section>
    </>
  );
};

/** What the shop knows about one kind of part, and every piece it had. */
export const KindDetailModal: React.FC<{ kindId: string; onClose: () => void }> = ({ kindId, onClose }) => {
  const { isAdmin } = useAuth();
  const { data: kind, error } = usePartKind(kindId);

  return (
    <Modal isOpen onClose={onClose} title={kind?.name ?? 'Kind of part'} size="lg" showCloseButton>
      <div className="space-y-6 p-4 sm:p-6">
        {error && <Alert variant="error">{apiErrorMessage(error)}</Alert>}
        {!kind && !error && <div className="flex justify-center py-8"><Spinner size="lg" /></div>}
        {kind && (
          <>
            <div className="text-sm text-gray-900 dark:text-gray-100">
              <p>{PART_SHAPE_LABELS[kind.shape]}. {kind.priceRange ? `Priced at ${priceRangeText(kind.priceRange, formatCurrency)}` : 'No price yet'}.</p>
              {kind.motorcycleModels.length > 0 && <p>Fits: {kind.motorcycleModels.map(motorcycleModelLabel).join(', ')}</p>}
              {!isAdmin() && kind.aliases.length > 0 && <p>Also called: {kind.aliases.join(', ')}</p>}
              {!isAdmin() && kind.notes && <p className="whitespace-pre-line">{kind.notes}</p>}
              {kind.isSafetyPart && <p className="font-medium text-red-700 dark:text-red-400">For brakes, steering or wheels. Cannot be sold.</p>}
            </div>
            <section className="space-y-2">
              <h3 className={headingClass}>Pieces ({kind.pieces.length})</h3>
              <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3">
                {kind.pieces.map((piece) => (
                  <li key={piece._id} className="space-y-1 text-sm">
                    <PartPhoto url={piece.photo} alt={piece.description} className="aspect-square w-full" />
                    <p className="font-medium text-black dark:text-gray-100">{piece.number}{piece.sellingPrice !== undefined && `, ${formatCurrency(piece.sellingPrice)}`}</p>
                    <p className="text-gray-600 wrap-anywhere dark:text-gray-400">{PART_STATE_LABELS[piece.state]}, {piece.branch.name}</p>
                  </li>
                ))}
              </ul>
            </section>
            {isAdmin() && (
              <>
                <ProductLink kind={kind} />
                <EditKind key={kind._id} kind={kind} onMerged={onClose} />
                <RecordHistory recordId={kind._id} version={JSON.stringify([kind.name, kind.product, kind.tags, kind.notes])} />
              </>
            )}
          </>
        )}
      </div>
    </Modal>
  );
};

export default KindDetailModal;
