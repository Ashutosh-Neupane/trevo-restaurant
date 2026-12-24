import { type CSSProperties, type MouseEvent } from 'react';
import { BellRing, CalendarClock, Eye, Loader2, Printer, QrCode, Receipt, Users } from 'lucide-react';
import { Badge, Button, cn } from '@trevo/ui';
import { formatCurrency } from '@trevo/core';
import type { Table, TableReservation } from '../lib/table-api';
import { TableShapeIcon } from './TableShapeIcon';
import TableActionsMenu from './TableActionsMenu';
import { formatReservationTime, isReservationLockWindowActive } from '../lib/table-utils';
import { t } from '../i18n';

/** Colours used by the spatial layout view (kept for LayoutView). */
export const TABLE_STATE_STYLES = {
  available: 'border-emerald-300 bg-emerald-50 text-emerald-900 hover:border-emerald-400',
  occupied: 'border-amber-400 bg-amber-50 text-amber-900',
  reserved: 'border-primary-400 bg-primary-50 text-primary-950 hover:border-primary-500',
  restricted: 'border-emerald-300 bg-emerald-50 text-emerald-900 opacity-60 cursor-not-allowed',
} as const;

export type TableStatus = 'free' | 'occupied' | 'billed' | 'reserved';

export interface TableOrderSummary {
  invoice: string;
  amount: number;
  pax: number;
  waiter?: string | null;
  /** First name to show; the login (email) is never shown. */
  waiter_name?: string | null;
  billed: boolean;
  since: string;
}

export const STATUS_STYLES: Record<TableStatus, { label: string; dot: string; tile: string; pill: string }> = {
  free: {
    label: 'Free',
    dot: 'bg-emerald-500',
    tile: 'border-gray-200 hover:border-emerald-300',
    pill: 'bg-emerald-50 text-emerald-700 border-emerald-200',
  },
  occupied: {
    label: 'Occupied',
    dot: 'bg-amber-500',
    tile: 'border-amber-300 bg-amber-50/40',
    pill: 'bg-amber-50 text-amber-800 border-amber-200',
  },
  billed: {
    label: 'Billing',
    dot: 'bg-azure-500',
    tile: 'border-azure-200 bg-azure-50/50',
    pill: 'bg-azure-50 text-azure-700 border-azure-200',
  },
  reserved: {
    label: 'Reserved',
    dot: 'bg-primary',
    tile: 'border-primary-300 bg-primary-50/40',
    pill: 'bg-primary-50 text-primary-800 border-primary-200',
  },
};

export function minutesSince(iso: string | null | undefined, now: number): number | null {
  if (!iso) return null;
  const ts = new Date(iso.replace(' ', 'T')).getTime();
  if (Number.isNaN(ts)) return null;
  return Math.max(0, Math.floor((now - ts) / 60000));
}

/** How long the order has been open, in words a waiter reads at a glance. */
function formatRunning(mins: number | null): string {
  if (mins === null) return '—';
  if (mins < 1) return 'just now';
  if (mins < 60) return `${mins} min`;
  return `${Math.floor(mins / 60)} h ${mins % 60} min`;
}

interface TableCardProps {
  table: Table;
  /** What the card shows as its name, e.g. "T1" for "Nepal Street T1" (the full name stays in its label). */
  label?: string;
  status: TableStatus;
  order?: TableOrderSummary | null;
  now: number;
  ready?: boolean;
  /** The waiter carried the ready food to this table. */
  onDelivered?: () => void;
  longRunning?: boolean;
  highlighted?: boolean;
  isReserved?: boolean;
  upcomingReservation?: TableReservation | null;
  activeReservation?: TableReservation | null;
  reservationEnabled?: boolean;
  mergeGroupLabel?: string;
  className?: string;
  /** Position in the grid, for a short entrance stagger. */
  index?: number;
  onMerge: () => void;
  onUnmerge: () => void;
  onTransferTable?: () => void;
  onTransferCaptain?: () => void;
  showCaptainTransfer?: boolean;
  onNavigate: () => void;
  onPreview: (event: MouseEvent<HTMLButtonElement>) => void;
  onPrint: (event: MouseEvent<HTMLButtonElement>) => void;
  isPrinting: boolean;
  onReserve?: () => void;
  isRestricted?: boolean;
  guestOrdering?: boolean;
  /** The waiter opened this table: guests can order from its QR. */
  guestsOpen?: boolean;
  onToggleGuests?: () => void;
  onClear?: () => void;
}

const TableCard = ({
  table,
  label,
  status,
  order = null,
  now,
  ready = false,
  onDelivered,
  longRunning = false,
  highlighted = false,
  isReserved = false,
  activeReservation = null,
  reservationEnabled = true,
  mergeGroupLabel,
  className,
  index = 0,
  onMerge,
  onUnmerge,
  onTransferTable,
  onTransferCaptain,
  showCaptainTransfer = false,
  onNavigate,
  onPreview,
  onPrint,
  isPrinting,
  onReserve,
  isRestricted = false,
  guestOrdering = false,
  guestsOpen = false,
  onToggleGuests,
  onClear,
}: TableCardProps) => {
  const occupied = table.occupied === 1;
  const style = STATUS_STYLES[status];
  const mins = occupied ? minutesSince(order?.since ?? table.latest_invoice_time, now) : null;
  const locked =
    isReserved &&
    !!activeReservation &&
    (activeReservation.is_lock_window_active || isReservationLockWindowActive(activeReservation)) &&
    activeReservation.status === 'Confirmed';
  const openable = !occupied && !isRestricted;
  // Tapping anywhere on a table opens it: a new order when free, the running one when not.
  const clickable = !isRestricted;

  return (
    <div
      role={clickable ? 'button' : 'group'}
      tabIndex={clickable ? 0 : -1}
      aria-label={`Table ${table.name}, ${style.label}`}
      onClick={(e) => {
        // The card's own buttons and its menu (rendered in a portal) handle themselves.
        const target = e.target as Element;
        if (!e.currentTarget.contains(target) || target.closest('button')) return;
        if (openable) onNavigate();
        else if (clickable) onPreview(e as unknown as Parameters<typeof onPreview>[0]);
      }}
      onKeyDown={(e) => {
        if (e.target === e.currentTarget && clickable && (e.key === 'Enter' || e.key === ' ')) {
          e.preventDefault();
          if (openable) onNavigate();
          else onPreview(e as unknown as Parameters<typeof onPreview>[0]);
        }
      }}
      style={{ '--i': index } as CSSProperties}
      className={cn(
        'animate-rise relative flex min-h-[10.5rem] min-w-0 flex-col rounded-xl border bg-white p-3 shadow-xs sm:p-3.5',
        // Status changes (free -> occupied -> billing) fade between colours instead of snapping.
        'transition-[background-color,border-color,box-shadow,transform] duration-200 ease-out',
        'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/40',
        style.tile,
        clickable && 'cursor-pointer hover:shadow-md active:scale-[0.985] active:shadow-xs',
        isRestricted && !occupied && 'opacity-60',
        longRunning && 'border-red-300',
        highlighted && 'ring-4 ring-amber-400 ring-offset-2',
        className,
      )}
    >
      <div className="flex items-start justify-between gap-2">
        <div className="flex min-w-0 items-center gap-2">
          <span className="relative hidden h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-gray-100 text-gray-600 min-[420px]:flex">
            <TableShapeIcon shape={table.table_shape || 'Rectangle'} className="h-4 w-4" />
            <span className={cn('absolute -right-0.5 -top-0.5 h-2.5 w-2.5 rounded-full ring-2 ring-white transition-colors duration-200', style.dot)} />
          </span>
          <div className="min-w-0">
            <p className="truncate text-base font-semibold leading-tight text-gray-900" title={mergeGroupLabel ?? table.name}>
              {label ?? table.name}
            </p>
            <p className="mt-0.5 flex items-center gap-1 text-caption tabular-nums text-gray-500">
              <Users className="h-3 w-3" aria-hidden="true" />
              {occupied && order?.pax ? `${order.pax} / ${table.no_of_seats ?? '—'}` : (table.no_of_seats ?? '—')}
              {table.is_take_away === 1 && <span className="ms-1 text-primary-700">· Take away</span>}
            </p>
          </div>
        </div>
        <TableActionsMenu
          table={table}
          reservationEnabled={reservationEnabled}
          onMerge={onMerge}
          onUnmerge={onUnmerge}
          onTransferTable={onTransferTable}
          onTransferCaptain={onTransferCaptain}
          showCaptainTransfer={showCaptainTransfer}
          onReserve={onReserve}
          guestOrdering={guestOrdering}
          guestsOpen={guestsOpen}
          onToggleGuests={onToggleGuests}
          onClear={onClear}
        />
      </div>

      <div className="mt-2.5 flex flex-wrap items-center gap-1.5">
        <Badge variant="outline" className={cn('border font-medium transition-colors duration-200', style.pill)}>
          {style.label}
        </Badge>
        {ready && (
          <Button
            type="button"
            size="sm"
            onClick={(e) => {
              e.stopPropagation();
              onDelivered?.();
            }}
            className="h-9 max-w-full animate-pulse gap-1 bg-emerald-600 px-2.5 text-sm hover:bg-emerald-700 [@media(pointer:coarse)]:h-11"
            aria-label="Food ready. Tap when it is on the table"
          >
            <BellRing className="h-3 w-3 shrink-0" />
            <span className="truncate">Ready<span className="max-[419px]:hidden"> · tap when served</span></span>
          </Button>
        )}
        {guestsOpen && (
          <Badge variant="outline" className="gap-1 border-amber-300 bg-amber-50 text-amber-800">
            <QrCode className="h-3 w-3" /> Guests can order
          </Badge>
        )}
        {locked && (
          <Badge variant="outline" className="gap-1 border-primary-200 bg-primary-50 text-primary-800">
            <CalendarClock className="h-3 w-3" /> {formatReservationTime(activeReservation?.reserved_at)}
          </Badge>
        )}
        {mergeGroupLabel && mergeGroupLabel !== table.name && (
          <span className="truncate text-caption text-primary-700" title={mergeGroupLabel}>
            {t('tables.merged_with_list', { tables: mergeGroupLabel })}
          </span>
        )}
      </div>

      {occupied ? (
        <>
          <div className="mt-auto pt-3">
            <p className="truncate text-sm text-gray-500 sm:text-caption">
              {order?.waiter ? `Waiter: ${order.waiter_name || order.waiter.split('@')[0]}` : 'Order open'}
            </p>
            {/* Time and amount share a line when there is room and stack on a narrow phone card. */}
            <div className="flex flex-wrap items-baseline justify-between gap-x-2">
              <p
                className={cn('whitespace-nowrap text-sm font-semibold tabular-nums sm:text-base', longRunning ? 'text-red-600' : 'text-gray-900')}
                title="How long this order has been open"
              >
                {formatRunning(mins)}
              </p>
              <p className="whitespace-nowrap text-base font-bold tabular-nums text-gray-900">
                {order ? <span key={order.amount} className="animate-pop inline-block origin-right">{formatCurrency(order.amount)}</span> : ''}
              </p>
            </div>
          </div>
          {/* Buttons sit side by side when both fit and wrap to full width when they do not. */}
          <div className="mt-3 flex flex-wrap gap-2">
            <Button size="sm"
              type="button"
              onClick={onPreview}
              disabled={isRestricted}
              className="flex-auto gap-1.5 px-3 font-semibold"
            >
              <Eye className="h-3.5 w-3.5 shrink-0" /> <span className="truncate">Open</span>
            </Button>
            <Button variant="outline" size="sm"
              type="button"
              onClick={onPrint}
              disabled={isPrinting}
              className="flex-auto gap-1.5 px-3 font-semibold"
            >
              {isPrinting ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : status === 'billed' ? <Receipt className="h-3.5 w-3.5" /> : <Printer className="h-3.5 w-3.5" />}
              <span className="truncate">{isPrinting ? 'Printing' : 'Estimate'}</span>
            </Button>
          </div>
        </>
      ) : (
        <p className="mt-auto pt-3 text-caption text-gray-500">{openable ? 'Tap to start an order' : ''}</p>
      )}
    </div>
  );
};

export default TableCard;
