'use client';

import React, { useMemo, useState } from 'react';
import { ChoiceButtons } from './ChoiceButtons';
import { KindPicker, NONE } from './KindPicker';
import { PartFacts } from './PartFacts';
import { Alert } from '@/components/ui/Alert';
import { Button } from '@/components/ui/Button';
import { Input } from '@/components/ui/Input';
import { Modal } from '@/components/ui/Modal';
import { useDecidePart, usePartMatches } from '@/hooks/useParts';
import { apiErrorMessage } from '@/lib/apiErrorMessage';
import { amountOf } from '@/lib/parts/partInput';
import { motorcycleModelId } from '@/types/motorcycleModel';
import { PART_SAFETY_LABELS, type PartDecisionPayload, type PartPiece, type PartSafety } from '@/types/part';

const DECISIONS = { for_sale: 'Put up for sale', rejected: 'Reject', not_for_sale: 'Keep, not for sale' } as const;

/** Where an admin says what a part is and what it costs, or turns it down. */
export const PartDecisionModal: React.FC<{ piece: PartPiece; onClose: () => void }> = ({ piece, onClose }) => {
  const [decision, setDecision] = useState<keyof typeof DECISIONS>('for_sale');
  const [kindId, setKindId] = useState<string | null>(piece.kind?._id ?? null);
  const [kindName, setKindName] = useState(piece.description);
  const [safety, setSafety] = useState<PartSafety | null>(piece.safety === 'unsure' ? null : piece.safety);
  const [price, setPrice] = useState(piece.suggestedPrice ? String(piece.suggestedPrice) : '');
  const [cost, setCost] = useState('');
  const [note, setNote] = useState('');
  const decide = useDecidePart(piece._id);

  const clues = useMemo(() => ({
    shape: piece.shape, text: `${piece.catalogueSearch} ${piece.description}`.slice(0, 200), tags: piece.tags,
    motorcycleModels: piece.motorcycleModels.map(motorcycleModelId), measurements: piece.measurements,
  }), [piece]);
  const matches = usePartMatches(clues);
  // The kind staff picked stays on offer even when it is not among the likeliest.
  const kinds = matches.data ?? [];
  const kind = kinds.find(({ _id }) => _id === kindId);

  const selling = decision === 'for_sale';
  const ready = selling
    ? Boolean(amountOf(price)) && safety === 'no' && (kindId === NONE ? kindName.trim() !== '' : kindId !== null)
    : note.trim() !== '';

  const submit = (event: React.FormEvent) => {
    event.preventDefault();
    const payload: PartDecisionPayload = {
      decision, safety: safety ?? undefined, note: note.trim() || undefined,
      ...(kindId === NONE ? selling && { newKindName: kindName.trim() } : kindId && { kind: kindId }),
      ...(selling && { price: amountOf(price), costPrice: amountOf(cost) }),
    };
    decide.mutate(payload, { onSuccess: onClose });
  };

  return (
    <Modal isOpen onClose={onClose} title={`${piece.number}: set a price`} size="lg" showCloseButton closeOnOverlay={false}>
      <form onSubmit={submit} className="space-y-6 p-4 sm:p-6">
        <PartFacts piece={piece} />
        <ChoiceButtons label="Decision" options={DECISIONS} value={decision} onChange={setDecision} />

        {selling && (
          <>
            <ChoiceButtons label="Is it for brakes, steering or wheels?" options={PART_SAFETY_LABELS} value={safety} onChange={setSafety} />
            {safety === 'yes' && <Alert variant="warning">Then it cannot be sold. Choose Keep, not for sale.</Alert>}
            <KindPicker
              label={piece.staffKind ? `Is it the same part? Staff picked ${piece.staffKind.name}.` : 'Is it the same part? Staff found nothing like it.'}
              kinds={kinds} isLoading={matches.isLoading} value={kindId} onChange={setKindId}
            />
            {kindId === NONE && <Input label="Name this new kind of part" value={kindName} onChange={(event) => setKindName(event.target.value)} maxLength={150} fullWidth />}
            {kind?.product && <Alert variant="info">This kind is now {kind.product.name} in the catalogue. Check that before pricing it here.</Alert>}
            <div className="grid gap-3 sm:grid-cols-2">
              <Input label="Price (₱)" type="number" inputMode="decimal" min={0} step="0.01" value={price} onChange={(event) => setPrice(event.target.value)} fullWidth />
              <Input label="Cost (₱)" type="number" inputMode="decimal" min={0} step="0.01" value={cost} onChange={(event) => setCost(event.target.value)} helperText="Leave empty if nobody knows" fullWidth />
            </div>
          </>
        )}
        <Input label={selling ? 'Note (optional)' : 'Reason'} value={note} onChange={(event) => setNote(event.target.value)} maxLength={500} fullWidth />

        {decide.error && <Alert variant="error">{apiErrorMessage(decide.error)}</Alert>}
        <Button type="submit" size="lg" fullWidth variant={decision === 'rejected' ? 'danger' : 'primary'} disabled={!ready} isLoading={decide.isPending}>
          {DECISIONS[decision]}
        </Button>
      </form>
    </Modal>
  );
};

export default PartDecisionModal;
