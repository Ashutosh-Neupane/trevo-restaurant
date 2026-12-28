import { ArrowRightLeft, Calendar, Eraser, Link2, MoreVertical, QrCode, Unlink, UserRound } from 'lucide-react';
import {
  Button,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@trevo/ui';
import { t } from '../i18n';
import { isMergedTable } from '../lib/table-utils';
import type { Table } from '../lib/table-api';

interface TableActionsMenuProps {
  table: Table;
  reservationEnabled?: boolean;
  onMerge?: () => void;
  onUnmerge?: () => void;
  onTransferTable?: () => void;
  onTransferCaptain?: () => void;
  showCaptainTransfer?: boolean;
  onReserve?: () => void;
  /** Guest QR ordering is on: the waiter can open this table for guests, or stop it. */
  guestOrdering?: boolean;
  guestsOpen?: boolean;
  onToggleGuests?: () => void;
  /** The guests left without paying: free the table (the order is cancelled with a reason). */
  onClear?: () => void;
}

/** Overflow menu on a table tile: merge, move, hand over, reserve. */
const TableActionsMenu = ({
  table,
  reservationEnabled = true,
  onMerge,
  onUnmerge,
  onTransferTable,
  onTransferCaptain,
  showCaptainTransfer = false,
  onReserve,
  guestOrdering = false,
  guestsOpen = false,
  onToggleGuests,
  onClear,
}: TableActionsMenuProps) => {
  const isAvailable = table.occupied === 0;
  const canUnmerge = isMergedTable(table) && isAvailable;
  const canReserve = reservationEnabled && !!onReserve && isAvailable;
  const canMove = !!onTransferTable;
  const canHandOver = showCaptainTransfer && !!onTransferCaptain;

  const canToggleGuests = guestOrdering && !!onToggleGuests && (isAvailable || guestsOpen);
  const canClear = !!onClear && !isAvailable;

  if (!onMerge && !canReserve && !canMove && !canHandOver && !canUnmerge && !canToggleGuests && !canClear) return null;

  // Not modal: its items open dialogs, and a modal menu that unmounts with the re-rendered table card can leave
  // the page blocked (pointer-events: none on <body>) after the dialog closes, e.g. after Transfer table.
  return (
    <DropdownMenu modal={false}>
      <DropdownMenuTrigger asChild>
        <Button
          variant="ghost"
          size="icon"
          className="-me-1.5 shrink-0 text-gray-500 hover:text-gray-900 md:me-0"
          aria-label={t('tables.table_actions')}
          onClick={(e) => e.stopPropagation()}
        >
          <MoreVertical className="h-4 w-4" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-52" onClick={(e) => e.stopPropagation()}>
        {canToggleGuests && (
          <DropdownMenuItem onSelect={() => onToggleGuests?.()}>
            <QrCode /> {guestsOpen ? 'Stop guest ordering' : 'Let guests order'}
          </DropdownMenuItem>
        )}
        {canReserve && (
          <DropdownMenuItem onSelect={() => onReserve?.()}>
            <Calendar /> Reserve table
          </DropdownMenuItem>
        )}
        {onMerge && (
          <DropdownMenuItem onSelect={() => onMerge()}>
            <Link2 /> {t('tables.merge_tables')}
          </DropdownMenuItem>
        )}
        {canMove && (
          <DropdownMenuItem onSelect={() => onTransferTable?.()}>
            <ArrowRightLeft /> {t('tables.transfer_table')}
          </DropdownMenuItem>
        )}
        {canHandOver && (
          <DropdownMenuItem onSelect={() => onTransferCaptain?.()}>
            <UserRound /> {t('tables.transfer_captain')}
          </DropdownMenuItem>
        )}
        {canClear && (
          <>
            <DropdownMenuSeparator />
            <DropdownMenuItem destructive onSelect={() => onClear?.()}>
              <Eraser /> Clear table (no payment)
            </DropdownMenuItem>
          </>
        )}
        {canUnmerge && (
          <>
            <DropdownMenuSeparator />
            <DropdownMenuItem destructive onSelect={() => onUnmerge?.()}>
              <Unlink /> {t('tables.unmerge_tables')}
            </DropdownMenuItem>
          </>
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  );
};

export default TableActionsMenu;
