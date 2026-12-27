'use client';

import React, { useMemo, useState } from 'react';
import Link from 'next/link';
import { ChoiceButtons } from './ChoiceButtons';
import { PartFacts } from './PartFacts';
import { RecordHistory } from '@/components/activity';
import { Alert } from '@/components/ui/Alert';
import { Button } from '@/components/ui/Button';
import { Combobox } from '@/components/ui/Combobox';
import { Input } from '@/components/ui/Input';
import { Modal } from '@/components/ui/Modal';
import { Spinner } from '@/components/ui/Spinner';
import { useAuth } from '@/hooks/useAuth';
import { groupByMake, useActiveMotorcycleModels } from '@/hooks/useMotorcycleModels';
import { useAddPartFit, useConfirmPartFit, usePartPiece, useUpdatePart, useWriteOffPart } from '@/hooks/useParts';
import { apiErrorMessage } from '@/lib/apiErrorMessage';
import { amountOf } from '@/lib/parts/partInput';
import { motorcycleModelLabel } from '@/types/motorcycleModel';
import { formatCurrency, formatDateTime } from '@/types/service';
import { PART_SAFETY_LABELS, PART_STATE_LABELS, type PartPiece } from '@/types/part';

const headingClass = 'text-base font-semibold text-black dark:text-gray-100';

/** What the part turned out to fit: how the shop learns what it had. */
const Fits: React.FC<{ piece: PartPiece; canConfirm: boolean }> = ({ piece, canConfirm }) => {
  const [text, setText] = useState('');
  const [bikeId, setBikeId] = useState('');
  const { data: bikes } = useActiveMotorcycleModels();
  const options = useMemo(
    () => groupByMake(bikes ?? []).flatMap(({ make, models }) =>
      models.map((model) => ({ value: model._id, label: motorcycleModelLabel(model), group: make }))),
    [bikes]
  );
  const add = useAddPartFit(piece._id);
  const confirm = useConfirmPartFit(piece._id);
  const save = () => add.mutate({ text: text.trim(), motorcycleModel: bikeId || undefined }, {
    onSuccess: () => { setText(''); setBikeId(''); },
  });

  return (
    <section className="space-y-3">
      <h3 className={headingClass}>What did it fit?</h3>
      {piece.fits.length > 0 && (
        <ul className="space-y-2 text-sm">
          {piece.fits.map((fit) => (
            <li key={fit._id} className="flex flex-wrap items-center justify-between gap-2 rounded-md bg-gray-50 p-3 dark:bg-gray-800">
              <span className="wrap-anywhere">
                {[fit.motorcycleModel && motorcycleModelLabel(fit.motorcycleModel), fit.text].filter(Boolean).join(': ')}
                <span className="block text-gray-600 dark:text-gray-400">
                  {fit.addedBy?.name ?? 'Unknown'}{fit.confirmedBy ? `, confirmed by ${fit.confirmedBy.name}` : ', not confirmed'}
                </span>
              </span>
              {canConfirm && !fit.confirmedBy && piece.kind && (
                <Button size="sm" variant="outline" isLoading={confirm.isPending} onClick={() => confirm.mutate(fit._id)}>Confirm</Button>
              )}
            </li>
          ))}
        </ul>
      )}
      <Combobox label="Motorcycle" options={options} value={bikeId} onChange={setBikeId} placeholder="If you know it" />
      <Input label="What the customer or mechanic said" value={text} onChange={(event) => setText(event.target.value)} maxLength={200} placeholder="Side stand of a Click 125" fullWidth />
      {(add.error ?? confirm.error) && <Alert variant="error">{apiErrorMessage(add.error ?? confirm.error)}</Alert>}
      <Button variant="outline" disabled={!text.trim()} isLoading={add.isPending} onClick={save}>Save what it fitted</Button>
    </section>
  );
};

/** Price, cost, safety answer and write-off. Admins only: the server refuses anyone else. */
const AdminActions: React.FC<{ piece: PartPiece }> = ({ piece }) => {
  const [price, setPrice] = useState(piece.sellingPrice ? String(piece.sellingPrice) : '');
  const [cost, setCost] = useState(piece.costPrice === undefined ? '' : String(piece.costPrice));
  const [reason, setReason] = useState('');
  const update = useUpdatePart(piece._id);
  const writeOff = useWriteOffPart(piece._id);
  const priced = Boolean(piece.product);
  const canPrice = piece.state === 'for_sale' || piece.state === 'reserved';
  const closed = ['written_off', 'rejected', 'sold'].includes(piece.state);
  const newPrice = canPrice && amountOf(price) !== piece.sellingPrice ? amountOf(price) : undefined;
  const newCost = amountOf(cost) !== piece.costPrice ? amountOf(cost) : undefined;

  return (
    <section className="space-y-4">
      <h3 className={headingClass}>Admin</h3>
      {priced && (
        <div className="space-y-3">
          <div className="grid gap-3 sm:grid-cols-2">
            <Input label="Price (₱)" type="number" inputMode="decimal" min={0} step="0.01" value={price} disabled={!canPrice} onChange={(event) => setPrice(event.target.value)} fullWidth />
            <Input label="Cost (₱)" type="number" inputMode="decimal" min={0} step="0.01" value={cost} onChange={(event) => setCost(event.target.value)}
              helperText={piece.costPrice === undefined ? 'Not known, so left out of profit' : undefined} fullWidth />
          </div>
          <Button disabled={newPrice === undefined && newCost === undefined} isLoading={update.isPending}
            onClick={() => update.mutate({ price: newPrice, costPrice: newCost })}>Save price and cost</Button>
        </div>
      )}
      {!closed && (
        <ChoiceButtons label="Is it for brakes, steering or wheels?" options={PART_SAFETY_LABELS} value={piece.safety}
          onChange={(safety) => update.mutate({ safety })} />
      )}
      {update.error && <Alert variant="error">{apiErrorMessage(update.error)}</Alert>}
      {!closed && piece.state !== 'reserved' && (
        <div className="space-y-2">
          <Input label="Write it off: lost, broken or thrown away" value={reason} onChange={(event) => setReason(event.target.value)} placeholder="Reason" maxLength={500} fullWidth />
          {writeOff.error && <Alert variant="error">{apiErrorMessage(writeOff.error)}</Alert>}
          <Button variant="danger" disabled={!reason.trim()} isLoading={writeOff.isPending} onClick={() => writeOff.mutate(reason.trim())}>Write off</Button>
        </div>
      )}
    </section>
  );
};

/** Everything about one part, and for admins its price, corrections and history. */
export const PartDetailModal: React.FC<{ pieceId: string; onClose: () => void }> = ({ pieceId, onClose }) => {
  const { isAdmin } = useAuth();
  const { data: piece, error } = usePartPiece(pieceId);

  return (
    <Modal isOpen onClose={onClose} title={piece ? `${piece.number}: ${PART_STATE_LABELS[piece.state]}` : 'Part'} size="lg" showCloseButton>
      <div className="space-y-6 p-4 sm:p-6">
        {error && <Alert variant="error">{apiErrorMessage(error)}</Alert>}
        {!piece && !error && <div className="flex justify-center py-8"><Spinner size="lg" /></div>}
        {piece && (
          <>
            {piece.sellingPrice !== undefined && <p className="text-2xl font-bold text-black dark:text-gray-100">{formatCurrency(piece.sellingPrice)}</p>}
            {piece.decisionNote && <Alert variant="info">{piece.decidedBy?.name ?? 'An admin'}: {piece.decisionNote}</Alert>}
            <PartFacts piece={piece} />
            {piece.kind && (
              <p className="text-sm text-gray-900 wrap-anywhere dark:text-gray-100">
                Kind: <strong>{piece.kind.name}</strong>
                {piece.kind.product && `, now ${piece.kind.product.name} in the catalogue`}
                {piece.staffKind && piece.staffKind._id !== piece.kind._id && ` (staff picked ${piece.staffKind.name})`}
              </p>
            )}
            {(piece.orders?.length ?? 0) > 0 && (
              <section className="space-y-1 text-sm">
                <h3 className={headingClass}>Sales it was on</h3>
                {piece.orders?.map((order) => (
                  <Link key={order._id} href={`/sales/${order._id}`} className="block py-2 text-black underline dark:text-gray-100">
                    {order.orderNumber}, {order.status}, {formatDateTime(order.createdAt)}
                  </Link>
                ))}
              </section>
            )}
            <Fits piece={piece} canConfirm={isAdmin()} />
            {isAdmin() && (
              <>
                <AdminActions key={piece.updatedAt} piece={piece} />
                <RecordHistory recordId={piece._id} version={piece.updatedAt} />
              </>
            )}
          </>
        )}
      </div>
    </Modal>
  );
};

export default PartDetailModal;
