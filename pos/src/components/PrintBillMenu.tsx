import type { ReactNode } from 'react';
import { CreditCard, FileText } from 'lucide-react';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@trevo/ui';
import type { PrintKind } from '../lib/print';
import { t } from '../i18n';

interface PrintBillMenuProps {
  /** The button that opens the menu. */
  children: ReactNode;
  onPrint: (kind: PrintKind) => void;
  disabled?: boolean;
  /** Optional extra entry that opens the order for payment. */
  onOpenPayment?: () => void;
}

/** Bill options of an unpaid order: show the guest an estimate, or take the payment. */
export function PrintBillMenu({ children, onPrint, disabled = false, onOpenPayment }: PrintBillMenuProps) {
  return (
    <DropdownMenu modal={false}>
      <DropdownMenuTrigger asChild disabled={disabled}>
        {children}
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" side="top" className="min-w-44">
        <DropdownMenuItem onSelect={() => onPrint('estimate')}>
          <FileText className="h-4 w-4" />
          {t('order.print_estimate')}
        </DropdownMenuItem>
        {onOpenPayment && (
          <DropdownMenuItem onSelect={onOpenPayment}>
            <CreditCard className="h-4 w-4" />
            {t('order.payment')}
          </DropdownMenuItem>
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
