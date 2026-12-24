import { useEffect, useState } from 'react';
import { Loader2 } from 'lucide-react';
import { Button, Textarea, showToast } from '@trevo/ui';
import { parseFrappeError } from '@trevo/core';
import BottomSheet from './BottomSheet';
import { cancelOrderWithReason } from '../lib/order-api';

interface CancelOrderSheetProps {
  invoice: string | null;
  label?: string;
  onClose: () => void;
  onCancelled: () => void;
}

/** Cancel an unpaid order; a reason is mandatory. */
const CancelOrderSheet = ({ invoice, label, onClose, onCancelled }: CancelOrderSheetProps) => {
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (invoice) setReason('');
  }, [invoice]);

  const confirm = async () => {
    if (!invoice) return;
    if (!reason.trim()) {
      showToast.error('Please enter a reason for cancelling.');
      return;
    }
    setBusy(true);
    try {
      await cancelOrderWithReason(invoice, reason.trim());
      showToast.success('Order cancelled.');
      onCancelled();
    } catch (err) {
      showToast.error(parseFrappeError(err, 'Failed to cancel the order.'));
    } finally {
      setBusy(false);
    }
  };

  return (
    <BottomSheet
      open={invoice !== null}
      onOpenChange={(o) => !o && !busy && onClose()}
      title={`Cancel ${label ?? 'order'}?`}
      description="The kitchen is told and the table is released. This cannot be undone."
    >
      <Textarea
        value={reason}
        onChange={(e) => setReason(e.target.value)}
        placeholder="Reason (required)"
        aria-label="Cancellation reason"
        maxLength={140}
        rows={3}
      />
      <div className="mt-3 grid grid-cols-2 gap-2">
        <Button variant="outline" className="h-12" onClick={onClose} disabled={busy}>
          Keep order
        </Button>
        <Button variant="destructive" className="h-12" onClick={confirm} disabled={busy || !reason.trim()}>
          {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : 'Cancel order'}
        </Button>
      </div>
    </BottomSheet>
  );
};

export default CancelOrderSheet;
