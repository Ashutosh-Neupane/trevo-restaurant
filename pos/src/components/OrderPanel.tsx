import { useEffect, useMemo, useRef, useState } from 'react';
import { enqueue, enqueueAppend, isNetworkFailure, type AppendItem } from '../lib/outbox';
import { useNavigate } from 'react-router-dom';
import {
  Trash2,
  Edit,
  Plus,
  Minus,
  Loader2,
  MessageSquare,
  MoreVertical,
  MoreHorizontal,
  RotateCw,
  ShoppingBag,
  ArrowRightLeft,
  Printer,
  XCircle,
  Receipt,
  ChefHat,
  WifiOff,
} from 'lucide-react';
import { usePOSStore, type OrderItem } from '../store/pos-store';
import { Sheet, SheetContent, SheetHeader, SheetTitle, SheetDescription, cn, ItemThumb } from '@trevo/ui';
import { shortTable } from '../kitchen/kitchenUtils';
import { formatCurrency, parseFrappeError, flt, derivePOSCapabilities } from '@trevo/core';
import { CustomerSelect } from './CustomerSelect';
import ProductDialog from './ProductDialog';
import OrderTypeSelect from './OrderTypeSelect';
import CommentDialog from './CommentDialog';
import OrderTabs from './OrderTabs';
import BottomSheet from './BottomSheet';
import CancelOrderSheet from './CancelOrderSheet';
import LineActionSheet from './LineActionSheet';
import MoveTableSheet from './MoveTableSheet';
import { Button } from '@trevo/ui';
import { Spinner } from '@trevo/ui';
import { reprintKot, syncOrder, tableTransfer } from '../lib/order-api';
import { printOfflineEstimate, printOrder, type PrintKind } from '../lib/print';
import { PrintBillMenu } from './PrintBillMenu';
import { getVacantTablesForBranch, type Table } from '../lib/table-api';
import { useRootStore } from '../store/root-store';
import type { RootState } from '../store/root-store';
import { showToast } from '@trevo/ui';
import { DINE_IN } from '../data/order-types';
import { useIsDesktop } from '../lib/useMediaQuery';
import { useConnectionState } from '../lib/useConnectionState';
import { useSentBaseline, useTableOrderPermissions, type SentOrderLine } from '../lib/useSentOrderLines';
import { t } from '../i18n';

// Someone has to receive these; table and take-away guests can stay anonymous.
const CUSTOMER_REQUIRED: string[] = ['Delivery', 'Phone In'];

const MIN_PAX = 1;
const MAX_PAX = 50;

const OrderPanel = () => {
  const {
    activeOrders,
    removeFromOrder,
    updateQuantity,
    updateItemComment,
    clearOrder,
    setSelectedItem,
    orderLoading,
    isOrderInteractionDisabled,
    isUpdatingOrder,
    posProfile,
    selectedOrderType,
    selectedTable,
    selectedRoom,
    selectedCustomer,
    setSelectedCustomer,
    selectedAggregator,
    resetOrderState,
    paymentModes,
    orderId,
    orderComment,
    setOrderComment,
    noOfPax,
    setNoOfPax,
    lastModifiedTime,
    categories,
  } = usePOSStore();
  const user = useRootStore((state: RootState) => state.user);
  const isDesktop = useIsDesktop();
  const navigate = useNavigate();
  const connection = useConnectionState();
  const baseline = useSentBaseline();
  const permissions = useTableOrderPermissions();

  const [editingItem, setEditingItem] = useState<OrderItem | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [isPrintingBill, setIsPrintingBill] = useState(false);
  const [showCommentDialog, setShowCommentDialog] = useState(false);
  // One id per send. Kept across retries of the same cart, dropped when the cart changes.
  const requestIdRef = useRef<string | null>(null);
  useEffect(() => {
    requestIdRef.current = null;
  }, [activeOrders, orderComment, selectedTable, noOfPax]);
  const [sheetOpen, setSheetOpen] = useState(false);
  const [sendError, setSendError] = useState<string | null>(null);
  const [actionsOpen, setActionsOpen] = useState(false);
  const [lineSheet, setLineSheet] = useState<SentOrderLine | null>(null);
  const [cancelOpen, setCancelOpen] = useState(false);
  const [moveOpen, setMoveOpen] = useState(false);
  const [moveDestinations, setMoveDestinations] = useState<Table[]>([]);
  const [moveLoading, setMoveLoading] = useState(false);
  const [reprinting, setReprinting] = useState(false);

  // Walk-in default: a new order starts with the POS profile's default customer,
  // so Send never fails just because nobody picked one.
  const defaultCustomer = posProfile?.customer ?? null;
  useEffect(() => {
    if (selectedCustomer || !defaultCustomer || isUpdatingOrder || orderLoading) return;
    if (selectedOrderType === 'Aggregators') return;
    setSelectedCustomer({ id: defaultCustomer, name: defaultCustomer, phone: '' });
  }, [selectedCustomer, defaultCustomer, isUpdatingOrder, orderLoading, selectedOrderType, setSelectedCustomer]);

  // A new send attempt starts clean once the cart or order changes.
  useEffect(() => {
    setSendError(null);
  }, [orderId, selectedTable]);

  const calculateItemTotal = (item: OrderItem) => {
    const basePrice = item.selectedVariant?.price || item.price;
    const addonsTotal = item.selectedAddons?.reduce((sum, addon) => sum + addon.price, 0) || 0;
    return flt((basePrice + addonsTotal) * item.quantity, 2);
  };

  const total = flt(
    activeOrders.reduce((sum, item) => sum + calculateItemTotal(item), 0),
    2
  );
  const cartQty = activeOrders.reduce((sum, item) => sum + item.quantity, 0);

  // Permissions for the open table order (server-authoritative). Without a table
  // context (takeaway/delivery, or still loading) behavior is unrestricted as before.
  const canModify = permissions ? permissions.modify : true;
  const canReduce = permissions ? permissions.reduce_items : true;
  const canRemove = permissions ? permissions.remove_items : true;
  const canView = permissions ? permissions.view : true;
  const capabilities = useMemo(() => derivePOSCapabilities(user, posProfile), [user, posProfile]);
  const canCancel = Boolean(orderId) && isUpdatingOrder && (permissions ? permissions.cancel || capabilities.canCancelOrder : capabilities.canCancelOrder);
  const canMoveTable = Boolean(orderId && selectedTable) && isUpdatingOrder && Boolean(permissions?.transfer_table);
  const canReprintKot = Boolean(orderId) && isUpdatingOrder && Boolean(permissions?.reprint_kot);
  const hasActions = canCancel || canMoveTable || canReprintKot;

  const handleEdit = (item: OrderItem) => {
    setSelectedItem({ ...item, variants: item.variants, addons: item.addons });
    setEditingItem(item);
  };

  const sentLineFor = (item: OrderItem): SentOrderLine | null => {
    const base = baseline?.get(item.uniqueId!);
    if (!base || base.quantity <= 0) return null;
    return {
      uniqueId: item.uniqueId!,
      id: item.id,
      name: item.name,
      price: item.price,
      comment: item.comment,
      baseQty: base.quantity,
      curQty: item.quantity,
      confirmedQty: Math.min(base.quantity, item.quantity),
    };
  };

  // Void of a sent item: the reason is mandatory and travels with the order as
  // part of its comment, so it reaches the kitchen and the audit trail.
  const handleVoid = (line: SentOrderLine, reason: string) => {
    const entry = `Void ${line.confirmedQty} x ${line.name}: ${reason}`;
    setOrderComment(orderComment ? `${orderComment}\n${entry}` : entry);
    removeFromOrder(line.uniqueId);
  };

  const handleSetQty = (line: SentOrderLine, qty: number) => {
    if (qty <= 0) removeFromOrder(line.uniqueId);
    else updateQuantity(line.uniqueId, qty);
  };

  const handleSubmit = async () => {
    try {
      if (!posProfile) {
        throw new Error(t('errors.pos_profile_not_found'));
      }

      if (!user?.name) {
        throw new Error(t('errors.user_not_logged_in'));
      }

      if (!canModify) {
        showToast.error('You do not have permission to modify this order.');
        return;
      }

      // Validate customer/aggregator details
      if (selectedOrderType === 'Aggregators') {
        if (!selectedAggregator?.customer) {
          showToast.error(t('errors.select_aggregator'));
          return;
        }
      } else if (!selectedCustomer?.name && CUSTOMER_REQUIRED.includes(selectedOrderType)) {
        showToast.error(t('errors.select_customer'));
        return;
      }

      // Validate table selection for dine-in orders
      if (selectedOrderType === DINE_IN && !selectedTable) {
        showToast.error(t('errors.select_table', { order_type: DINE_IN }));
        return;
      }

      // Offline, order already on the server: only added dishes can be saved. Changes to what was
      // already sent (less, removed, other notes) need the server, so they wait for a connection.
      if (connection === 'offline' && isUpdatingOrder) {
        if (!baseline || !orderId) {
          setSendError("You're offline and this order was not loaded. Try again when you're back online.");
          return;
        }
        const added: AppendItem[] = [];
        for (const item of activeOrders) {
          const sentQty = baseline.get(item.uniqueId!)?.quantity ?? 0;
          if (item.quantity < sentQty) {
            setSendError("You're offline. Taking dishes off a sent order needs a connection. Put the quantity back.");
            return;
          }
          if (item.quantity > sentQty) {
            added.push({
              item: item.id,
              item_name: item.name,
              rate: item.selectedVariant?.price || item.price,
              qty: item.quantity - sentQty,
              comment: item.comment || undefined,
            });
          }
        }
        if (added.length === 0) {
          setSendError("You're offline. There is nothing new to send.");
          return;
        }
        enqueueAppend(orderId, added, selectedTable ? `Table ${selectedTable} (added dishes)` : 'Added dishes');
        resetOrderState();
        setSheetOpen(false);
        showToast.success("Added dishes saved. They will be sent when you're back online.");
        return;
      }

      setSendError(null);
      setIsSubmitting(true);

      requestIdRef.current ??= crypto.randomUUID();
      const orderData = {
        client_request_id: requestIdRef.current,
        items: activeOrders.map((item) => ({
          item: item.id,
          item_name: item.name,
          rate: item.selectedVariant?.price || item.price,
          qty: item.quantity,
          comment: item.comment || undefined,
        })),
        no_of_pax: noOfPax,
        pos_profile: posProfile.name,
        order_type: selectedOrderType,
        table: selectedTable || undefined,
        room: selectedRoom || undefined,
        // Empty for a walk-in guest: the server fills in the walk-in customer.
        customer: selectedOrderType === 'Aggregators' ? selectedAggregator?.customer : (selectedCustomer?.name ?? ''),
        aggregator_id: selectedOrderType === 'Aggregators' ? selectedAggregator?.customer : undefined,
        cashier: posProfile.cashier,
        owner: posProfile.owner,
        mode_of_payment: paymentModes[0],
        last_invoice: isUpdatingOrder ? orderId : null,
        last_modified_time: isUpdatingOrder ? (lastModifiedTime || undefined) : undefined,
        invoice: isUpdatingOrder ? orderId : null,
        waiter: user.name,
        comments: orderComment || undefined,
      };

      const label = selectedTable ? `Table ${selectedTable}` : selectedOrderType;
      // Offline: keep a new order on the phone and send it when the connection returns.
      if (connection === 'offline') {
        enqueue(orderData, label);
        requestIdRef.current = null;
        resetOrderState();
        setSheetOpen(false);
        showToast.success(`${label} saved. It will be sent when you're back online.`);
        return;
      }

      let result: Awaited<ReturnType<typeof syncOrder>>;
      try {
        result = await syncOrder(orderData);
      } catch (err) {
        // The reply never came. The same request id makes a later send safe.
        if (!isUpdatingOrder && isNetworkFailure(err)) {
          enqueue(orderData, label);
          requestIdRef.current = null;
          resetOrderState();
          setSheetOpen(false);
          showToast.success(`${label} saved. It will be sent when the connection returns.`);
          return;
        }
        throw err;
      }

      // sync_order returns { status: 'Failure' } instead of throwing when the
      // write is rejected (stale last_modified_time, table already occupied,
      // or the invoice was already billed by another user). The cart is kept.
      if (result?.message && typeof result.message === 'object' && 'status' in result.message && result.message.status === 'Failure') {
        const message = isUpdatingOrder ? t('errors.order_modified') : t('errors.order_sync_failed');
        setSendError(`${message} Your cart is kept.`);
        showToast.error(message);
        return;
      }

      // Reset all states after successful order submission
      requestIdRef.current = null;
      resetOrderState();
      setSheetOpen(false);
      showToast.success(isUpdatingOrder ? t('success.order_updated') : t('success.order_created'));
      if (result?.message && typeof result.message === 'object' && 'kot_problem' in result.message) {
        showToast.error('The order is saved, but the kitchen ticket did not go through. We are trying again. Tell the kitchen if it does not appear.');
      }
      const unrouted = result?.message && typeof result.message === 'object' ? (result.message as { kot_unrouted?: unknown }).kot_unrouted : undefined;
      if (Array.isArray(unrouted) && unrouted.length > 0) {
        // The sale is not blocked. These dishes reached no kitchen, so tell the waiter to pass them on.
        const names = unrouted.map(String);
        const shown = names.slice(0, 4).join(', ') + (names.length > 4 ? ` and ${names.length - 4} more` : '');
        showToast.warning(`${shown} did not go to any kitchen. Tell the kitchen yourself, and ask the manager to fix it in Kitchens & printers.`);
      }
    } catch (error) {
      console.error('Failed to sync order:', error);
      setSendError('Could not send the order. Your cart is kept. Tap Retry.');
      showToast.error(parseFrappeError(error, t('errors.failed_process_order')));
    } finally {
      setIsSubmitting(false);
    }
  };

  const handlePrintBill = async (kind: PrintKind) => {
    if (!orderId || !posProfile) return;
    if (connection === 'offline') {
      // No connection: only an estimate, drawn on the phone. The tax bill needs the server and a paid order.
      if (kind !== 'estimate') {
        showToast.error('The final bill can only be printed when you are online, after payment.');
        return;
      }
      try {
        await printOfflineEstimate({
          title: posProfile.name,
          where: selectedTable ? `Table ${selectedTable}` : selectedOrderType,
          lines: activeOrders.map((i) => ({
            name: i.name,
            qty: i.quantity,
            amount: calculateItemTotal(i),
            note: i.comment?.trim() || undefined,
          })),
          total,
          money: formatCurrency,
          qzHost: posProfile.print_type === 'qz' ? posProfile.qz_host : null,
        });
        if (posProfile.print_type === 'network') {
          showToast.info('Your shop printer connects through the server, so this printed from the phone. Connect again to use it.');
        }
      } catch {
        showToast.error('Could not print the estimate. Check the printer connection.');
      }
      return;
    }
    setIsPrintingBill(true);
    try {
      await printOrder({ orderId, posProfile, kind });
      showToast.success(kind === 'estimate' ? t('order.estimate_printed') : t('success.printed'));
    } catch (error) {
      showToast.error(t('errors.print_failed', { reason: parseFrappeError(error, 'Print failed') }));
    } finally {
      setIsPrintingBill(false);
    }
  };

  const handleOpenMoveTable = async () => {
    const branch = posProfile?.branch;
    if (!selectedTable || !branch) {
      showToast.error('Unable to move this table.');
      return;
    }
    setActionsOpen(false);
    setMoveDestinations([]);
    setMoveLoading(true);
    setMoveOpen(true);
    try {
      setMoveDestinations(await getVacantTablesForBranch(branch, selectedTable));
    } catch (error) {
      setMoveOpen(false);
      showToast.error(parseFrappeError(error, 'Failed to load free tables.'));
    } finally {
      setMoveLoading(false);
    }
  };

  const handleMoveConfirm = async (newTable: string) => {
    if (!selectedTable || !orderId) return;
    await tableTransfer(selectedTable, newTable, orderId);
    setMoveOpen(false);
    resetOrderState();
    setSheetOpen(false);
    showToast.success('Table moved.');
  };

  const handleReprintKot = async () => {
    if (!orderId) return;
    setActionsOpen(false);
    setReprinting(true);
    try {
      await reprintKot(orderId);
      showToast.success('KOT reprinted.');
    } catch (error) {
      showToast.error(parseFrappeError(error, 'Failed to reprint KOT.'));
    } finally {
      setReprinting(false);
    }
  };

  const EmptyCartUI = () => (
    <div className="flex flex-1 flex-col items-center justify-center p-8 text-center">
      <div className="mb-4 flex h-16 w-16 items-center justify-center rounded-full bg-gray-100">
        <ShoppingBag className="h-7 w-7 text-gray-400" />
      </div>
      <h3 className="mb-1 text-heading text-gray-900">{t('cart.empty_title')}</h3>
      <p className="max-w-xs text-body text-gray-500">{t('cart.empty_subtitle')}</p>
      <div className="mt-4 hidden text-caption text-gray-400 lg:block">{t('cart.double_click_hint')}</div>
    </div>
  );

  const LoadingOrderUI = () => (
    <div className="h-96">
      <Spinner message={t('cart.loading_order')} />
    </div>
  );

  const isInteractionDisabled = isOrderInteractionDisabled() || isSubmitting || !canModify;

  const qtyButton = 'h-8 w-8 rounded-full p-0 max-lg:h-10 max-lg:w-10';
  // Fits inside the 44/40px pax box, the same height as the customer box beside it.
  const paxButton = 'h-9 w-9 rounded-md p-0 lg:h-8 lg:w-8';

  const header = (
    <div className={cn('flex-shrink-0 space-y-2 border-b border-gray-200 px-3 py-3', !isDesktop && 'border-b-0')}>
      <div className="flex items-center gap-2">
        <div className="min-w-0 flex-1">
          <OrderTabs disabled={isInteractionDisabled} />
        </div>
        {hasActions && (
          <Button
            variant="outline"
            size="icon"
            aria-label={t('order.order_actions')}
            onClick={() => setActionsOpen(true)}
            disabled={reprinting}
            className="h-9 w-9 max-lg:h-11 max-lg:w-11"
          >
            {reprinting ? <Loader2 className="h-4 w-4 animate-spin" /> : <MoreVertical className="h-4 w-4" />}
          </Button>
        )}
      </div>
      <OrderTypeSelect disabled={isInteractionDisabled}>
        <div className="min-w-0 flex-1"><CustomerSelect disabled={isInteractionDisabled} /></div>
        <div className="flex h-11 shrink-0 items-center gap-0.5 rounded-lg border border-gray-200 bg-white pe-1 ps-2.5 shadow-sm lg:h-10" role="group" aria-label={t('cart.pax')}>
          <span className="text-sm font-medium text-gray-600">{t('cart.pax')}</span>
          <Button
            onClick={() => setNoOfPax(Math.max(MIN_PAX, noOfPax - 1))}
            variant="ghost"
            size="icon"
            aria-label="Fewer guests"
            className={paxButton}
            disabled={isInteractionDisabled || noOfPax <= MIN_PAX}
          >
            <Minus className="h-4 w-4" />
          </Button>
          <span className="w-5 text-center text-sm font-semibold tabular-nums">{noOfPax}</span>
          <Button
            onClick={() => setNoOfPax(Math.min(MAX_PAX, noOfPax + 1))}
            variant="ghost"
            size="icon"
            aria-label="More guests"
            className={paxButton}
            disabled={isInteractionDisabled || noOfPax >= MAX_PAX}
          >
            <Plus className="h-4 w-4" />
          </Button>
        </div>
      </OrderTypeSelect>
      {!canView && (
        <p className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-800">
          This order belongs to another captain. You can't view or change it.
        </p>
      )}
      {canView && !canModify && (
        <p className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-800">
          View only: you don't have permission to modify this order right now.
        </p>
      )}
    </div>
  );

  const iconByCourse = new Map(categories.map((c) => [c.name, c.icon]));
  const lines = activeOrders.map((item) => {
    const sent = sentLineFor(item);
    // Sent items go down only with reduce_items; they can always go up (a new round).
    const minQty = sent ? (canReduce ? 1 : sent.baseQty) : 0;
    const extras = [item.selectedVariant?.name, ...(item.selectedAddons ?? []).map((a) => a.name)].filter(Boolean).join(', ');
    const note = item.comment?.trim();
    const info = (
      <>
        <span className="flex min-w-0 items-center gap-1.5">
          <span className="line-clamp-2 text-sm font-semibold leading-5 text-gray-900">{item.name}</span>
          {sent && (
            <span className="shrink-0 rounded-full bg-gray-100 px-1.5 py-px text-[11px] font-medium text-gray-600">
              Sent
            </span>
          )}
        </span>
        {extras && <span className="block truncate text-xs leading-4 text-gray-600">{extras}</span>}
        {note && <span className="block truncate text-xs italic leading-4 text-gray-500">"{note}"</span>}
        <span className="mt-0.5 flex items-center gap-2 text-xs leading-4">
          <span className="font-medium tabular-nums text-gray-700">{formatCurrency(calculateItemTotal(item))}</span>
          {!sent && !note && !extras && (
            <span className="flex items-center gap-1 text-gray-500 group-hover:text-primary-700">
              <Edit className="h-3 w-3" />
              {t('cart.note_extras')}
            </span>
          )}
        </span>
      </>
    );
    return (
      <li
        key={item.uniqueId}
        className={cn('flex items-center gap-2 py-2 pe-2 ps-3', isInteractionDisabled && 'opacity-50')}
      >
        {/* Small dish picture (same source and placeholder as the menu tile). Phones skip it to keep the line roomy. */}
        <div className="hidden h-10 w-10 shrink-0 overflow-hidden rounded-lg bg-gray-100 sm:block">
          <ItemThumb
            src={item.image}
            courseName={item.course}
            courseIcon={iconByCourse.get(item.course)}
            iconClassName="h-5 w-5"
          />
        </div>
        {sent ? (
          <div className="min-w-0 flex-1">{info}</div>
        ) : (
          <Button
            onClick={() => handleEdit(item)}
            variant="plain"
            size="auto"
            aria-label={t('cart.edit_item')}
            title={t('cart.note_extras')}
            className="group -my-1 -ms-1.5 min-h-11 min-w-0 flex-1 flex-col items-stretch justify-center rounded-lg px-1.5 py-1 text-start font-normal hover:bg-gray-50"
            disabled={isInteractionDisabled}
          >
            {info}
          </Button>
        )}

        <div className="flex shrink-0 items-center gap-1">
          <Button
            onClick={() => {
              const newQuantity = Math.max(0, Math.round((item.quantity - 1) * 1000) / 1000);
              if (newQuantity <= 0) {
                removeFromOrder(item.uniqueId!);
              } else {
                updateQuantity(item.uniqueId!, newQuantity);
              }
            }}
            variant="outline"
            size="icon"
            aria-label="Decrease quantity"
            className={qtyButton}
            disabled={isInteractionDisabled || (sent !== null && item.quantity <= minQty)}
          >
            <Minus className="h-4 w-4" />
          </Button>
          <span className="w-6 text-center text-sm font-semibold tabular-nums">{item.quantity}</span>
          <Button
            onClick={() => updateQuantity(item.uniqueId!, Math.round((item.quantity + 1) * 1000) / 1000)}
            variant="outline"
            size="icon"
            aria-label="Increase quantity"
            className={qtyButton}
            disabled={isInteractionDisabled}
          >
            <Plus className="h-4 w-4" />
          </Button>
        </div>

        {sent ? (
          <Button
            onClick={() => setLineSheet(sent)}
            variant="ghost"
            size="icon"
            className="h-8 w-8 shrink-0 max-lg:h-10 max-lg:w-10"
            aria-label="Item actions"
            disabled={isInteractionDisabled}
          >
            <MoreHorizontal className="h-4 w-4" />
          </Button>
        ) : (
          <Button
            onClick={() => removeFromOrder(item.uniqueId!)}
            variant="ghost"
            size="icon"
            aria-label="Remove item"
            className="h-8 w-8 shrink-0 text-red-500 hover:bg-red-50 hover:text-red-600 max-lg:h-10 max-lg:w-10"
            disabled={isInteractionDisabled}
          >
            <Trash2 className="h-4 w-4" />
          </Button>
        )}
      </li>
    );
  });

  const list = (
    <div className={cn('p-2', isDesktop ? 'flex-1 overflow-y-auto bg-gray-50' : 'bg-gray-50')}>
      <ul className="divide-y divide-gray-100 rounded-xl border border-gray-200 bg-white">{lines}</ul>
      {activeOrders.length > 0 && (
        <Button
          onClick={clearOrder}
          variant="ghost"
          size="sm"
          className="mt-1 w-full text-gray-500 hover:text-gray-800"
          disabled={isInteractionDisabled}
        >
          {t('cart.clear_cart')}
        </Button>
      )}
    </div>
  );

  const footer = (
    <div
      className={cn(
        'flex-shrink-0 border-t border-gray-200 bg-white px-3 pb-3 pt-2.5',
        !isDesktop && 'pb-[max(0.75rem,env(safe-area-inset-bottom))]'
      )}
    >
      {sendError && (
        <div role="alert" className="mb-3 flex items-center justify-between gap-2 rounded-lg bg-red-50 px-3 py-2 text-sm text-red-800">
          <span>{sendError}</span>
          <Button variant="outline" size="sm" className="shrink-0 gap-1" onClick={handleSubmit} disabled={isInteractionDisabled}>
            <RotateCw className="h-4 w-4" />
            Retry
          </Button>
        </div>
      )}
      <div className="mb-2.5 flex items-center gap-2">
        <Button
          onClick={() => setShowCommentDialog(true)}
          variant="outline"
          size="icon"
          aria-label={orderComment ? t('cart.edit_comment') : t('cart.add_comment')}
          className={cn('h-9 w-9 shrink-0 max-lg:h-11 max-lg:w-11', orderComment ? 'border-primary/40 bg-primary-50 text-primary-700' : 'text-gray-500')}
          disabled={isInteractionDisabled}
          title={orderComment ? t('cart.edit_comment') : t('cart.add_comment')}
        >
          <MessageSquare className="h-4 w-4" />
        </Button>
        <div className="min-w-0 flex-1 text-xs leading-4 text-gray-500">
          <p>{cartQty} {cartQty === 1 ? 'item' : 'items'}</p>
          <p className="line-clamp-2">VAT / service charge added at billing</p>
        </div>
        <div className="shrink-0 text-end">
          <p className="text-xs leading-4 text-gray-500">{t('cart.total')}</p>
          <p className="text-title leading-7 tabular-nums text-gray-900">{formatCurrency(total)}</p>
        </div>
      </div>
      <div className="flex gap-2">
        {isUpdatingOrder && (
          <PrintBillMenu
            onPrint={handlePrintBill}
            onOpenPayment={() => navigate(orderId ? `/orders?pay=${encodeURIComponent(orderId)}` : '/orders')}
            disabled={isSubmitting || isPrintingBill}
          >
            <Button
              type="button"
              variant="outline"
              className="h-12 shrink-0 gap-1.5 px-4"
              disabled={isSubmitting || isPrintingBill}
            >
              {isPrintingBill ? <Loader2 className="h-4 w-4 animate-spin" /> : <Receipt className="h-4 w-4" />}
              Bill
            </Button>
          </PrintBillMenu>
        )}
        <Button
          onClick={handleSubmit}
          variant="default"
          className="h-12 flex-1 gap-2 text-base"
          disabled={isInteractionDisabled}
        >
          {isSubmitting ? (
            <>
              <Loader2 className="h-4 w-4 animate-spin" />
              {isUpdatingOrder ? t('cart.updating_order') : t('cart.processing_order')}
            </>
          ) : (
            <>
              <ChefHat className="h-5 w-5" />
              {isUpdatingOrder ? t('cart.update_order') : t(posProfile?.has_kitchen === false ? 'cart.place_order' : 'cart.add_new_order')}
            </>
          )}
        </Button>
      </div>
    </div>
  );

  const body = (
    <>
      {isDesktop ? (
        <>
          {header}
          {orderLoading ? <LoadingOrderUI /> : activeOrders.length === 0 ? <EmptyCartUI /> : list}
        </>
      ) : (
        <div className="min-h-0 flex-1 overflow-y-auto">
          {header}
          {orderLoading ? <LoadingOrderUI /> : activeOrders.length === 0 ? <EmptyCartUI /> : list}
        </div>
      )}
      {!orderLoading && activeOrders.length > 0 && footer}
    </>
  );

  const dialogs = (
    <>

      {editingItem && (
        <ProductDialog
          onClose={() => {
            setEditingItem(null);
            setSelectedItem(null);
          }}
          editMode
          initialVariant={editingItem.selectedVariant}
          initialAddons={editingItem.selectedAddons}
          initialQuantity={editingItem.quantity}
          itemToReplace={editingItem}
        />
      )}

      <CommentDialog
        isOpen={showCommentDialog}
        onClose={() => setShowCommentDialog(false)}
        onSave={setOrderComment}
        initialComment={orderComment}
      />

      <LineActionSheet
        line={lineSheet}
        canModify={canModify}
        canReduce={canReduce}
        canRemove={canRemove}
        onClose={() => setLineSheet(null)}
        onSetQty={handleSetQty}
        onSaveNote={(line, note) => updateItemComment(line.uniqueId, note)}
        onVoid={handleVoid}
      />

      <BottomSheet open={actionsOpen} onOpenChange={setActionsOpen} title={t('order.order_actions')}>
        <div className="grid gap-2">
          {canMoveTable && (
            <Button variant="outline" className="h-12 justify-start" onClick={() => void handleOpenMoveTable()}>
              <ArrowRightLeft className="me-2 h-4 w-4" />
              Move table
            </Button>
          )}
          {canReprintKot && (
            <Button variant="outline" className="h-12 justify-start" onClick={() => void handleReprintKot()}>
              <Printer className="me-2 h-4 w-4" />
              Reprint KOT
            </Button>
          )}
          {canCancel && (
            <Button
              variant="outline"
              className="h-12 justify-start text-red-600"
              onClick={() => {
                setActionsOpen(false);
                setCancelOpen(true);
              }}
            >
              <XCircle className="me-2 h-4 w-4" />
              {t('order.cancel_order')}
            </Button>
          )}
        </div>
      </BottomSheet>

      <MoveTableSheet
        open={moveOpen}
        sourceTable={selectedTable ?? ''}
        tables={moveDestinations}
        loading={moveLoading}
        onClose={() => setMoveOpen(false)}
        onConfirm={handleMoveConfirm}
      />

      <CancelOrderSheet
        invoice={cancelOpen ? orderId : null}
        label={selectedTable ? `table ${shortTable(selectedTable, posProfile?.branch ?? undefined)}` : 'order'}
        onClose={() => setCancelOpen(false)}
        onCancelled={() => {
          setCancelOpen(false);
          resetOrderState();
          setSheetOpen(false);
        }}
      />
    </>
  );

  if (isDesktop) {
    return (
      <div className="flex h-full w-[clamp(22rem,30vw,36rem)] shrink-0 flex-col border-s border-gray-200 bg-white">
        {connection === 'offline' && <OfflineNote />}
        {body}
        {dialogs}
      </div>
    );
  }

  // The branch name in front of every table ("Nepal Street T1") is left out here: it wastes the narrow bar.
  const where = selectedTable ? `Table ${shortTable(selectedTable, posProfile?.branch)}` : null;
  return (
    <>
      <div className="shrink-0 border-t border-gray-200 bg-white px-3 py-2">
        <Button
          variant={cartQty > 0 ? 'default' : 'outline'}
          className={cn('h-12 w-full justify-between gap-3 rounded-xl px-4 text-base', cartQty > 0 && 'shadow-md')}
          onClick={() => setSheetOpen(true)}
          aria-haspopup="dialog"
        >
          <span className="flex min-w-0 items-center gap-2">
            <ShoppingBag className="h-5 w-5 shrink-0" />
            <span className="truncate">
              {where ? `${where} · ` : ''}
              {cartQty > 0
                ? `${cartQty} ${cartQty === 1 ? 'item' : 'items'} · ${formatCurrency(total)}`
                : where ? 'No items yet' : 'Choose table or order type'}
            </span>
          </span>
          <span className="shrink-0 font-semibold">{cartQty > 0 ? 'View' : 'Open'}</span>
        </Button>
      </div>
      <Sheet open={sheetOpen} onOpenChange={setSheetOpen}>
        <SheetContent side="bottom" hideClose className="h-[92dvh]">
          <SheetHeader className="flex-row items-center justify-between pe-4">
            <div>
              <SheetTitle>{isUpdatingOrder ? 'Update order' : 'Current order'}</SheetTitle>
              <SheetDescription className="text-xs">
                {cartQty} {cartQty === 1 ? 'item' : 'items'}
                {where ? ` · ${where}` : ''}
              </SheetDescription>
            </div>
            <Button variant="ghost" size="sm" onClick={() => setSheetOpen(false)}>
              Close
            </Button>
          </SheetHeader>
          {connection === 'offline' && <OfflineNote />}
          {body}
        </SheetContent>
      </Sheet>
      {dialogs}
    </>
  );
};

const OfflineNote = () => (
  <div role="status" className="flex shrink-0 items-center gap-2 bg-amber-50 px-4 py-2 text-sm text-amber-900">
    <WifiOff className="h-4 w-4" />
    Offline. Your cart is kept.
  </div>
);

export default OrderPanel;
