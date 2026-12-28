import React, { useEffect, useMemo, useRef } from 'react';
import { Ban, Clock, User, UserCheck, Receipt, Printer, Pencil, GitBranch, GitMerge, ChefHat, Utensils, ShoppingBag, RotateCcw } from 'lucide-react';
import { Badge, Button, Sheet, SheetContent, SheetTitle, cn } from '@trevo/ui';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogFooter } from '@trevo/ui';
import { showToast } from '@trevo/ui';
import OrderStatusSidebar from '../components/OrderStatusSidebar';
import { useRootStore } from '../store/root-store';
import { formatCurrency, parseFrappeError } from '@trevo/core';
import type { FrappeResponse } from '@trevo/core';
import { Spinner } from '@trevo/ui';
import { Textarea } from '@trevo/ui';
import { usePOSStore } from '../store/pos-store';
import { useNavigate, useSearchParams } from 'react-router-dom';
import PaymentDialog from '../components/PaymentDialog';
import BillSplitDialog from '../components/BillSplitDialog';
import BillMergeDialog from '../components/BillMergeDialog';
import OrderActionsMenu from '../components/OrderActionsMenu';
import SplitGroupPanel from '../components/SplitGroupPanel';
import MergedBillPanel from '../components/MergedBillPanel';
import { DEFAULT_BILL_PRINT_FORMAT, printOrder, type PrintKind } from '../lib/print';
import { call } from '@trevo/core';
import { splitBill } from '../lib/order-api';
import {
  getOrdersTabForInvoice,
  getSplitGroup,
  getCombinedOrderTotals,
  isMergedBill,
  resolvePrintFormat,
  mapSplitGroupInvoiceToPOSInvoice,
  type POSInvoice,
  type SplitGroupInvoice,
} from '../lib/invoice-api';
import { formatMergedTableLabel } from '../lib/table-utils';
import { t } from '../i18n';
import RefundDialog from '../components/RefundDialog';
import { shortTable } from '../kitchen/kitchenUtils';

interface KotStatus {
  name: string;
  type: string;
  production: string;
  start_time_prep?: string | null;
  start_time_serv?: string | null;
  order_status?: string | null;
}

function kotState(k: KotStatus): { label: string; tone: string } {
  if (k.start_time_serv) return { label: 'Served', tone: 'bg-emerald-50 text-emerald-700 border-emerald-200' };
  if (k.start_time_prep) return { label: 'Cooking', tone: 'bg-amber-50 text-amber-800 border-amber-200' };
  return { label: 'Queued', tone: 'bg-gray-50 text-gray-600 border-gray-200' };
}

function getOrderTableLabel(order: Pick<POSInvoice, 'restaurant_table' | 'custom_merged_tables'>) {
  if (!order.restaurant_table) return null;
  return formatMergedTableLabel(order.restaurant_table, order.custom_merged_tables);
}

/** A consolidated bill is a paid bill that already has its Sales Invoice; staff only need "Paid". */
function statusLabel(status: string) {
  const shown = status === 'Consolidated' ? 'Paid' : status;
  return t(`order_status_types.${shown.toLowerCase().replace(/ /g, '_')}`);
}

/** A refund shows as a refund, not as one more paid bill. */
function shownStatus(order: Pick<POSInvoice, 'status' | 'is_return'>) {
  return order.is_return ? 'Return' : order.status;
}

function isOrderEditable(status: string) {
  return status === 'Draft' || status === 'Unbilled' || status === 'Recently Paid';
}

function isSplitBill(order: Pick<POSInvoice, 'split_total' | 'custom_split_group' | 'custom_split_from'>) {
  return (
    (order.split_total ?? 0) >= 2 ||
    !!order.custom_split_group ||
    !!order.custom_split_from
  );
}

export default function Orders() {
  const { 
    orders,
    orderLoading,
    error,
    selectedStatus,
    pagination,
    selectedOrder,
    selectedOrderItems,
    selectedOrderTaxes,
    selectedOrderLoading,
    selectedOrderError,
    fetchOrders,
    setSelectedStatus,
    goToNextPage,
    goToPreviousPage,
    selectOrder,
    clearSelectedOrder,
    orderSearchQuery
  } = useRootStore();

  const posStore = usePOSStore();
  const navigate = useNavigate();
  // "T1" rather than "Nepal Street T1": the branch is already known on this screen.
  const shortTableLabel = (label: string | null) => (label ? shortTable(label, posStore.posProfile?.branch ?? undefined) : '');
  // /orders?names=A,B (from "Needs attention"): only list those orders until cleared.
  const [searchParams, setSearchParams] = useSearchParams();
  const namesParam = searchParams.get('names') || '';
  const onlyNames = useMemo(() => new Set(namesParam.split(',').filter(Boolean)), [namesParam]);
  const shownOrders = useMemo(
    () => (onlyNames.size ? orders.filter((o) => onlyNames.has(o.name)) : orders),
    [orders, onlyNames],
  );
  const mounted = useRef(false);
  // /orders?pay=INV (the order panel's Payment button): open that bill's payment.
  const payName = searchParams.get('pay');
  const [cancelDialogOpen, setCancelDialogOpen] = React.useState(false);
  const [cancelReason, setCancelReason] = React.useState('');
  const [cancelLoading, setCancelLoading] = React.useState(false);
  const [editLoading, setEditLoading] = React.useState(false);
  const [showPaymentDialog, setShowPaymentDialog] = React.useState(false);
  const [showRefundDialog, setShowRefundDialog] = React.useState(false);
  const [showSplitDialog, setShowSplitDialog] = React.useState(false);
  const [showMergeDialog, setShowMergeDialog] = React.useState(false);
  const [orderActionsMenuOpen, setOrderActionsMenuOpen] = React.useState(false);
  const [isPrinting, setIsPrinting] = React.useState(false);
  const [canCancelInvoice, setCanCancelInvoice] = React.useState(false);
  const [kots, setKots] = React.useState<KotStatus[]>([]);

  // Kitchen ticket status for the open order.
  React.useEffect(() => {
    setKots([]);
    if (!selectedOrder?.name) return;
    let live = true;
    call
      .get<FrappeResponse<KotStatus[]>>('frappe.client.get_list', {
        doctype: 'Trevo KOT',
        filters: { invoice: selectedOrder.name },
        fields: ['name', 'type', 'production', 'start_time_prep', 'start_time_serv', 'order_status'],
        order_by: 'creation asc',
        limit_page_length: 20,
      })
      .then((res) => live && setKots(res.message ?? []))
      .catch(() => undefined);
    return () => {
      live = false;
    };
  }, [selectedOrder?.name]);

  React.useEffect(() => {
    if (selectedOrder?.name) {
      call.get<FrappeResponse<{ has_permission?: boolean }>>('frappe.client.has_permission', { doctype: 'POS Invoice', docname: selectedOrder.name, perm_type: 'cancel' })
        .then((res) => {
          setCanCancelInvoice(res.message?.has_permission === true);
        })
        .catch(() => {
          setCanCancelInvoice(false);
        });
    } else {
      setCanCancelInvoice(false);
    }
  }, [selectedOrder?.name]);

  const canSplitBill = useMemo(() => {
    if (!selectedOrder || selectedOrderItems.length === 0) return false;

    const hasSplittableItems =
      selectedOrderItems.length >= 2 ||
      selectedOrderItems.some((item) => item.qty > 1);
    if (!hasSplittableItems) return false;

    // Tab label (Unbilled/Draft) is a UI filter; doc status is always "Draft" for open bills.
    // Use invoice_printed to distinguish pre-print vs post-print split eligibility.
    const invoicePrinted = String(selectedOrder.invoice_printed);
    return invoicePrinted === '0' || invoicePrinted === '1';
  }, [selectedOrder, selectedOrderItems]);

  const isSecondaryMergedBill = useMemo(() => {
    if (!selectedOrder) return false;
    return orders.some((order) => order.custom_merged_pos_invoice === selectedOrder.name);
  }, [orders, selectedOrder]);

  const canMergeBill = useMemo(() => {
    if (!selectedOrder || selectedOrderItems.length === 0) return false;
    if (!isOrderEditable(selectedOrder.status)) return false;
    if (isMergedBill(selectedOrder)) return false;
    if (isSecondaryMergedBill) return false;
    return true;
  }, [selectedOrder, selectedOrderItems, isSecondaryMergedBill]);

  const selectedOrderTotals = useMemo(() => {
    if (!selectedOrder) {
      return { grandTotal: 0, roundedTotal: 0 };
    }
    return getCombinedOrderTotals(selectedOrder);
  }, [selectedOrder]);

  useEffect(() => {
    setOrderActionsMenuOpen(false);
  }, [selectedOrder?.name]);

  useEffect(() => {
    if (!payName) return;
    if (selectedStatus !== 'Draft') {
      void setSelectedStatus('Draft');
    } else if (selectedOrder?.name !== payName) {
      const order = orders.find((o) => o.name === payName);
      if (order) void selectOrder(order);
    } else if (!selectedOrderLoading) {
      setShowPaymentDialog(true);
      setSearchParams({}, { replace: true });
    }
  }, [payName, selectedStatus, selectedOrder?.name, selectedOrderLoading, orders, selectOrder, setSelectedStatus, setSearchParams]);

  useEffect(() => {
    fetchOrders();
  }, [fetchOrders]);

  useEffect(() => {
    if (!mounted.current) {
      mounted.current = true;
      return; // Skip the first run
    }
    fetchOrders();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [orderSearchQuery]);


  // Function to format the date and time
  const formatDateTime = (date: string, time: string) => {
    const formattedDate = new Date(date + ' ' + time).toLocaleString('en-US', {
      month: 'short',
      day: 'numeric',
      hour: 'numeric',
      minute: 'numeric',
      hour12: true
    });
    return formattedDate;
  };

  const handleOrderClick = (order: POSInvoice) => {
    selectOrder(order);
  };

  // Helper function to get badge variant based on order status
  const getBadgeVariant = (status: string) => {
    switch (status) {
      case 'Draft':
      case 'Unbilled':
        return 'secondary';
      case 'Recently Paid':
      case 'Paid':
      case 'Consolidated':
        return 'default';
      case 'Return':
        return 'destructive';
      default:
        return 'default';
    }
  };

  async function handleCancelOrder() {
    if (!selectedOrder) return;
    if (!cancelReason.trim()) {
      showToast.error(t('errors.enter_cancel_reason'));
      return;
    }
    setCancelLoading(true);
    try {
      await call.post('trevo.trevo.doctype.trevo_order.trevo_order.cancel_order', {
        invoice_id: selectedOrder.name,
        reason: cancelReason
      })
      showToast.success(t('success.order_cancelled'));
      setCancelDialogOpen(false);
      setCancelReason('');
      clearSelectedOrder();
      fetchOrders();
    } catch (err) {
      showToast.error(parseFrappeError(err, t('errors.failed_cancel_order')));
    } finally {
      setCancelLoading(false);
    }
  }

  async function handleEditOrder() {
    if (!selectedOrder) return;
    setEditLoading(true);
    try {
      const res = await fetch(`/api/method/frappe.client.get?doctype=POS+Invoice&name=${selectedOrder.name}`);
      if (!res.ok) throw new Error('Failed to fetch order details');
      const data = await res.json();
      const order = data.message;

      // Build the cart items from the draft order
      const items = (order.items || []).map((item: { item_code: string; item_name: string; rate: number; qty: number; amount: number; image?: string; name: string; description?: string }) => ({
        id: item.item_code,
        name: item.item_name,
        price: item.rate,
        quantity: item.qty,
        amount: item.amount,
        image: item.image || null,
        uniqueId: item.name,
        item: item.item_code,
        item_name: item.item_name,
        item_image: null,
        course: '',
        description: item.description || '',
        special_dish: 0,
        tax_rate: 0,
      }));

      // Open the draft order as a new tab without disturbing existing tabs.
      // If the same draft is already open, it will just switch to that tab.
      posStore.openDraftOrderInNewTab({
        orderId: order.name,
        orderType: order.order_type,
        customer: { id: order.customer, name: order.customer_name, phone: order.mobile_number },
        table: order.restaurant_table || null,
        room: order.custom_restaurant_room || null,
        items,
      });

      // Redirect to POS page
      navigate('/pos');
    } catch (err) {
      showToast.error(parseFrappeError(err, t('errors.failed_edit_order')));
    } finally {
      setEditLoading(false);
    }
  }


  // Payment comes first: an unpaid order can only be printed as an estimate.
  const isUnpaid = selectedOrder?.status === 'Draft' || selectedOrder?.status === 'Unbilled';
  const canRefund =
    !selectedOrder?.is_return && (selectedOrder?.status === 'Paid' || selectedOrder?.status === 'Consolidated');

  async function handlePrintOrder(kind: PrintKind) {
    if (!selectedOrder || !posStore.posProfile) return;
    setIsPrinting(true);
    try {
      await printOrder({
        orderId: selectedOrder.name,
        posProfile: posStore.posProfile,
        printFormat: resolvePrintFormat(selectedOrder, posStore.posProfile.print_format),
        kind,
      });
      showToast.success(kind === 'estimate' ? t('order.estimate_printed') : t('success.printed'));
      if (kind === 'estimate') return;
      selectOrder({ ...selectedOrder, invoice_printed: 1 });
    } catch (err) {
      showToast.error(t('errors.print_failed', { reason: err instanceof Error ? err.message : String(err) }));
    } finally {
      setIsPrinting(false);
    }
  }

  async function handleRefundCreated(returnInvoice: string) {
    showToast.success(t('refund.success_toast', { invoice: returnInvoice }));
    try {
      await fetchOrders();
    } catch (err) {
      showToast.error(parseFrappeError(err, t('refund.refresh_failed')));
    }
  }

  async function handlePrintRefund(returnInvoice: string) {
    if (!posStore.posProfile) throw new Error(t('refund.print_failed'));
    await printOrder({
      orderId: returnInvoice,
      posProfile: posStore.posProfile,
      printFormat: DEFAULT_BILL_PRINT_FORMAT,
      kind: 'bill',
    });
  }

  async function handleSplitBill(payload: {
    itemsToMove: Array<{ name: string; qty: number }>;
    customer?: string;
  }) {
    if (!selectedOrder) return;
    const result = await splitBill(selectedOrder.name, payload.itemsToMove, payload.customer);
    showToast.success(t('bill_split.split_success', { invoice: result.new_invoice }));

    await fetchOrders();

    const splitGroup = await getSplitGroup(result.new_invoice).catch(() => null);
    if (splitGroup?.invoices?.length) {
      const enriched = new Map(
        splitGroup.invoices.map((inv) => [inv.name, mapSplitGroupInvoiceToPOSInvoice(inv)])
      );
      useRootStore.setState((state) => ({
        orders: state.orders.map((o) => enriched.get(o.name) ?? o),
      }));
    }

    const newInvoice = splitGroup?.invoices.find((inv) => inv.name === result.new_invoice);
    if (newInvoice) {
      await selectOrder(mapSplitGroupInvoiceToPOSInvoice(newInvoice));
      return;
    }

    const newOrder = useRootStore.getState().orders.find((o) => o.name === result.new_invoice);
    if (newOrder) {
      await selectOrder(newOrder);
    }
  }

  async function handleMergeBill() {
    if (!selectedOrder) return;
    await fetchOrders();
    const updated = useRootStore.getState().orders.find((o) => o.name === selectedOrder.name);
    if (updated) {
      await selectOrder(updated);
    }
  }

  async function openSecondaryInvoice(invoiceName: string) {
    const inList = orders.find((o) => o.name === invoiceName);
    if (inList) {
      await selectOrder(inList);
      return;
    }
    await fetchOrders();
    const refreshed = useRootStore.getState().orders.find((o) => o.name === invoiceName);
    if (refreshed) {
      await selectOrder(refreshed);
    }
  }

  async function openRelatedInvoice(sibling: SplitGroupInvoice) {
    const tab = getOrdersTabForInvoice(sibling);

    if (tab !== selectedStatus) {
      await setSelectedStatus(tab);
    }

    const inList = useRootStore.getState().orders.find((o) => o.name === sibling.name);
    await selectOrder(inList ?? mapSplitGroupInvoiceToPOSInvoice(sibling));
  }

  if (error) {
    return (
      <div className="flex items-center justify-center h-screen">
        <div className="text-center">
          <p className="text-xl font-semibold text-red-600 mb-2">Failed to load orders</p>
          <p className="text-gray-600">{error}</p>
        </div>
      </div>
    );
  }

  return (
    <div className="flex h-full flex-col overflow-hidden bg-zinc-50">
      <OrderStatusSidebar
        selectedStatus={selectedStatus}
        setSelectedStatus={setSelectedStatus}
      />

      <div className="flex-1 overflow-y-auto p-4 pb-24 sm:p-6">
          {onlyNames.size > 0 && (
            <div className="mb-3 flex items-center justify-between rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-sm text-amber-900">
              <span>Showing {onlyNames.size} order{onlyNames.size === 1 ? '' : 's'} that need attention</span>
              <Button variant="link" size="sm" type="button" className="font-semibold text-amber-900 underline" onClick={() => setSearchParams({}, { replace: true })}>
                Show all
              </Button>
            </div>
          )}
          {orderLoading ? (
            <div className="flex h-full items-center justify-center">
              <Spinner message={t('common.loading')} />
            </div>
          ) : shownOrders.length === 0 ? (
            <div className="animate-rise mt-16 flex flex-col items-center gap-3 text-center text-gray-500">
              <span className="flex h-14 w-14 items-center justify-center rounded-full bg-white text-gray-400 shadow-xs ring-1 ring-gray-200" aria-hidden="true">
                <Receipt className="h-7 w-7" />
              </span>
              <p>{t('orders.no_orders_found')}</p>
            </div>
          ) : (
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3 2xl:grid-cols-4">
              {shownOrders.map((order, orderIndex) => {
                const splitBill = isSplitBill(order);
                const mergedBill = isMergedBill(order);
                const cardTotal = mergedBill
                  ? order.rounded_total + Math.round(order.custom_merged_total ?? 0)
                  : order.rounded_total;
                const tableLabel = getOrderTableLabel(order);
                const TypeIcon = order.restaurant_table ? Utensils : ShoppingBag;

                return (
                  <Button variant="plain" size="auto"
                    type="button"
                    key={order.name}
                    onClick={() => handleOrderClick(order)}
                    style={{ '--i': orderIndex } as React.CSSProperties}
                    className={cn(
                      'animate-rise min-w-0 flex-col items-stretch justify-start gap-3 rounded-xl border bg-white p-4 shadow-xs',
                      'transition-[border-color,box-shadow,transform] duration-150 hover:border-gray-300 hover:shadow-md active:scale-[0.99]',
                      selectedOrder?.name === order.name ? 'border-primary ring-2 ring-primary/20 hover:border-primary' : 'border-gray-200',
                    )}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="flex min-w-0 items-center gap-3">
                        <span
                          className={cn(
                            'flex h-10 w-10 shrink-0 items-center justify-center rounded-lg',
                            order.restaurant_table ? 'bg-primary-50 text-primary-700' : 'bg-gray-100 text-gray-600',
                          )}
                          aria-hidden="true"
                        >
                          <TypeIcon className="h-5 w-5" />
                        </span>
                        <div className="min-w-0">
                          <p className="truncate text-base font-semibold leading-snug text-gray-900">
                            {tableLabel ? `Table ${shortTableLabel(tableLabel)}` : t(`order_types.${order.order_type.toLowerCase().replace(/ /g, '_')}`)}
                          </p>
                          <p className="truncate text-caption tabular-nums text-gray-500" title={order.name}>
                            {order.name}
                          </p>
                        </div>
                      </div>
                      <Badge variant={getBadgeVariant(shownStatus(order))} className="shrink-0">
                        {statusLabel(shownStatus(order))}
                      </Badge>
                    </div>
                    {(mergedBill || splitBill) && (
                      <div className="flex flex-wrap gap-1.5">
                        {mergedBill && (
                          <Badge variant="outline" className="gap-1 border-primary-200 bg-primary-50 text-primary-700">
                            <GitMerge className="h-3 w-3" />
                            {t('bill_merge.merged_bill')}
                          </Badge>
                        )}
                        {splitBill && (
                          <Badge variant="outline" className="gap-1 border-primary-200 bg-primary-50 text-primary-700">
                            <GitBranch className="h-3 w-3" />
                            {(order.split_total ?? 0) >= 2
                              ? t('bill_split.split_indicator', { index: order.split_index ?? 0, total: order.split_total ?? 0 })
                              : t('bill_split.split_bill')}
                          </Badge>
                        )}
                      </div>
                    )}
                    <div className="flex items-end justify-between gap-2 border-t border-gray-100 pt-3">
                      <div className="min-w-0">
                        <p className="truncate text-sm text-gray-900">{order.customer}</p>
                        <p className="flex items-center gap-1.5 text-caption tabular-nums text-gray-500">
                          <Clock className="h-3 w-3" aria-hidden="true" />
                          {formatDateTime(order.posting_date, order.posting_time)}
                        </p>
                      </div>
                      <span className="shrink-0 text-heading font-bold tabular-nums text-gray-900">{formatCurrency(cardTotal)}</span>
                    </div>
                  </Button>
                );
              })}
            </div>
          )}
          {!orderLoading && (pagination.currentPage > 1 || pagination.hasNextPage) && (
            <div className="flex items-center justify-center gap-x-4 py-6">
              <Button onClick={goToPreviousPage} disabled={pagination.currentPage === 1} variant="outline" className="w-20" size="xs">
                {t('orders.pagination.previous')}
              </Button>
              <span className="text-sm text-muted-foreground">
                {t('orders.pagination.page', { number: pagination.currentPage.toString() })}
              </span>
              <Button onClick={goToNextPage} disabled={!pagination.hasNextPage} variant="outline" className="w-20" size="xs">
                {t('orders.pagination.next')}
              </Button>
            </div>
          )}
      </div>

      {/* Order detail */}
      <Sheet open={!!selectedOrder} onOpenChange={(open) => !open && clearSelectedOrder()}>
        <SheetContent side="right" className="animate-slide-in-end w-full gap-0 p-0 sm:max-w-md" aria-describedby={undefined}>
        <SheetTitle className="sr-only">Order details</SheetTitle>
        {!selectedOrder ? null : selectedOrderLoading ? (
          <div className="flex h-full items-center justify-center">
            <Spinner message={t('common.loading')} />
          </div>
        ) : selectedOrderError ? (
          <div className="flex h-full flex-col items-center justify-center p-6 text-center text-red-500">
            <p className="mb-2 text-lg font-medium">Failed to load order details</p>
            <p className="text-sm">{selectedOrderError}</p>
          </div>
        ) : (
          <>
            {/* Fixed Header */}
            <div className="sticky top-0 z-20 border-b border-gray-200 bg-white py-3 ps-5 pe-12 sm:py-4">
              <div className="flex items-center justify-between gap-3">
                {/* Bill number with its status under it, the actions to the right (the sheet's own Close sits after them). */}
                <div className="min-w-0 flex-1">
                  <h2 className="truncate text-title tabular-nums text-gray-900 max-sm:text-xl">
                    {selectedOrder.name}
                  </h2>
                  <Badge variant={getBadgeVariant(shownStatus(selectedOrder))} className="mt-1">
                    {statusLabel(shownStatus(selectedOrder))}
                  </Badge>
                  {!!selectedOrder.is_return && selectedOrder.return_against && (
                    <p className="mt-1 text-caption tabular-nums text-gray-500">
                      {t('refund.refund_of', { invoice: selectedOrder.return_against })}
                    </p>
                  )}
                </div>
                <div className="flex shrink-0 items-center gap-2">
                  {isOrderEditable(selectedOrder.status) && (
                    <>
                      <OrderActionsMenu
                        isOpen={orderActionsMenuOpen}
                        onOpenChange={setOrderActionsMenuOpen}
                        showMergeBill={canMergeBill}
                        onMergeBill={() => setShowMergeDialog(true)}
                        showSplitBill={canSplitBill}
                        onSplitBill={() => setShowSplitDialog(true)}
                      />
                      <Button variant="secondary" size="icon"
                        type="button"
                        className="w-auto min-w-11 px-2"
                        aria-label="Edit order"
                        onClick={handleEditOrder}
                        disabled={editLoading}
                      >
                        <Pencil className="w-4 h-4" />
                        {editLoading && <span className="ms-2 text-xs">{t('common.loading')}</span>}
                      </Button>
                      {canCancelInvoice && (
                        <Button variant="secondary" size="icon"
                          type="button"
                          className="text-red-600"
                          aria-label="Cancel order"
                          onClick={() => setCancelDialogOpen(true)}
                        >
                          <Ban className="w-4 h-4" />
                        </Button>
                      )}
                    </>
                  )}
                </div>
              </div>
              {((selectedOrder.split_total ?? 0) >= 2 ||
                isSplitBill(selectedOrder) ||
                isMergedBill(selectedOrder)) && (
                <div className="mt-2 flex flex-wrap items-center gap-2">
                  {(selectedOrder.split_total ?? 0) >= 2 || isSplitBill(selectedOrder) ? (
                    <Badge
                      variant="outline"
                      className="gap-1 border-primary-200 bg-primary-50 text-primary-700 hover:bg-primary-50"
                    >
                      <GitBranch className="h-3 w-3" />
                      {(selectedOrder.split_total ?? 0) >= 2
                        ? t('bill_split.split_indicator', {
                            index: selectedOrder.split_index ?? 0,
                            total: selectedOrder.split_total ?? 0,
                          })
                        : t('bill_split.split_bill')}
                    </Badge>
                  ) : null}
                  {isMergedBill(selectedOrder) ? (
                    <Badge
                      variant="outline"
                      className="gap-1 border-primary-200 bg-primary-50 text-primary-700 hover:bg-primary-50"
                    >
                      <GitMerge className="h-3 w-3" />
                      {t('bill_merge.merged_bill')}
                    </Badge>
                  ) : null}
                </div>
              )}
            </div>
            {/* Cancel Order Dialog */}
            <Dialog open={cancelDialogOpen} onOpenChange={setCancelDialogOpen}>
              <DialogContent>
                <DialogHeader>
                  <DialogTitle>{t('order.cancel_order')}</DialogTitle>
                  <DialogDescription>
                    {t('order.cancel_effect')}
                  </DialogDescription>
                </DialogHeader>
                <div className="px-6 mb-3">
                <Textarea
                  placeholder={t('order.cancel_reason_placeholder')}
                  aria-label="Cancellation reason"
                  value={cancelReason}
                  onChange={e => setCancelReason(e.target.value)}
                  disabled={cancelLoading}
                  maxLength={140}
                  rows={3}
                  autoFocus
                />
                <p className="mt-1 text-right text-caption text-gray-400">{cancelReason.length}/140</p>
                </div>
                <DialogFooter>
                  <Button variant="outline" onClick={() => setCancelDialogOpen(false)} disabled={cancelLoading}>
                    {t('order.keep_order')}
                  </Button>
                  <Button variant="danger" onClick={handleCancelOrder} disabled={cancelLoading || !cancelReason.trim()}>
                    {cancelLoading ? t('common.cancelling') : t('order.cancel_order')}
                  </Button>
                </DialogFooter>
              </DialogContent>
            </Dialog>
            {/* Scrollable Content Area */}
            <div className="flex-1 overflow-y-auto overscroll-contain p-5">
              <SplitGroupPanel
                invoiceName={selectedOrder.name}
                onOpenInvoice={openRelatedInvoice}
              />

              <MergedBillPanel
                order={selectedOrder}
                onOpenSecondary={openSecondaryInvoice}
              />

              {kots.length > 0 && (
                <div className="animate-rise mb-5 rounded-xl border border-gray-200 bg-gray-50 p-3">
                  <p className="mb-2 flex items-center gap-1.5 text-caption font-medium uppercase tracking-wide text-gray-500">
                    <ChefHat className="h-3.5 w-3.5" /> Kitchen
                  </p>
                  <ul className="space-y-1.5">
                    {kots.map((k) => {
                      const st = kotState(k);
                      return (
                        <li key={k.name} className="flex items-center justify-between gap-2 text-sm">
                          <span className="min-w-0 truncate text-gray-700">
                            {k.production} <span className="text-gray-500">· {k.type === 'Order Modified' ? 'Added items' : k.type}</span>
                          </span>
                          <Badge variant="outline" className={cn('shrink-0 border transition-colors duration-200', st.tone)}>{st.label}</Badge>
                        </li>
                      );
                    })}
                  </ul>
                </div>
              )}

              <div className="mb-6">
                <div className="grid grid-cols-2 gap-x-4 gap-y-3 rounded-xl border border-gray-200 p-3">
                  {/* First column: customer and time */}
                  <div className="space-y-3">
                    <div className="flex items-center gap-3 text-sm">
                      <User className="h-4 w-4 shrink-0 text-gray-500" aria-hidden="true" />
                      <span className="min-w-0 truncate font-medium text-gray-900">{selectedOrder.customer}</span>
                    </div>
                    <div className="flex items-center gap-3 text-sm">
                      <Clock className="h-4 w-4 shrink-0 text-gray-500" aria-hidden="true" />
                      <span className="tabular-nums text-gray-600">{formatDateTime(selectedOrder.posting_date, selectedOrder.posting_time)}</span>
                    </div>
                  </div>
                  {/* Second column: waiter and table */}
                  <div className="space-y-3">
                    <div className="flex items-center gap-3 text-sm">
                      <UserCheck className="h-4 w-4 shrink-0 text-gray-500" aria-hidden="true" />
                      <span className="min-w-0 truncate text-gray-600" title={selectedOrder.waiter}>{selectedOrder.waiter?.split('@')[0]}</span>
                    </div>
                    {selectedOrder.restaurant_table && (
                      <div className="flex items-center gap-3 text-sm">
                        <Utensils className="h-4 w-4 shrink-0 text-gray-500" aria-hidden="true" />
                        <span className="min-w-0 truncate text-gray-600">{shortTableLabel(getOrderTableLabel(selectedOrder))}</span>
                      </div>
                    )}
                  </div>
                </div>
              </div>

              {/* Order Items */}
              <div className="mb-6">
                <h3 className="mb-2 text-heading text-gray-900">{t('order.items_title')}</h3>
                <div className="divide-y divide-gray-100">
                  {selectedOrderItems.map((item, index) => (
                    <div key={index} className="animate-rise flex items-start justify-between gap-3 py-2.5" style={{ '--i': index } as React.CSSProperties}>
                      <div className="min-w-0 flex-1">
                        <p className="break-words text-sm font-medium text-gray-900">{item.item_name}</p>
                        <p className="text-xs tabular-nums text-gray-500">Qty: {item.qty}</p>
                      </div>
                      <div className="text-right">
                        <p className="text-sm font-semibold tabular-nums text-gray-900">
                          {formatCurrency(item.amount)}
                        </p>
                      </div>
                    </div>
                  ))}
                </div>
              </div>

              {/* Taxes */}
              {selectedOrderTaxes.length > 0 && (
                <div className="mb-6">
                  <h3 className="mb-2 text-heading text-gray-900">{t('order.taxes_charges')}</h3>
                  <div className="space-y-2">
                    {selectedOrderTaxes.map((tax, index) => (
                      <div key={index} className="flex justify-between items-center py-1">
                        <span className="text-sm text-gray-600">{tax.description}</span>
                        <span className="text-sm font-medium tabular-nums text-gray-900">
                          {formatCurrency(tax.rate)}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>

            {/* Sticky Bottom Section - Single Row: Print | Payment | Total */}
            <div className="sticky bottom-0 z-10 border-t border-gray-200 bg-white p-4 pb-[max(1rem,env(safe-area-inset-bottom))] shadow-[0_-4px_12px_-6px_hsl(var(--black)/0.08)]">
              {/* Phone: the total on its own line above the buttons, so a long total never squeezes them. */}
              <div className="flex w-full flex-wrap items-center gap-3 sm:flex-nowrap">
                {/* Print Icon Button */}
                <Button
                  type="button"
                  variant={isUnpaid ? 'outline' : 'default'}
                  className={cn('shrink-0 gap-2', !isOrderEditable(selectedOrder.status) && 'max-sm:flex-1')}
                  onClick={() => handlePrintOrder(isUnpaid ? 'estimate' : 'bill')}
                  disabled={isPrinting}
                >
                  <Printer className="h-5 w-5" />
                  {isUnpaid ? t('order.estimate') : t('order.print_bill')}
                </Button>
                {/* Payment Button - Only show for Draft, Unbilled, and Recently Paid orders */}
                {isOrderEditable(selectedOrder.status) && (
                  <Button
                    className="flex-1"
                    onClick={() => {
                      setShowPaymentDialog(true);
                    }}
                  >
                    {t('order.payment')}
                  </Button>
                )}
                {canRefund && (
                  <Button
                    type="button"
                    variant="outline"
                    className="shrink-0 gap-2 cursor-pointer max-sm:flex-1"
                    onClick={() => setShowRefundDialog(true)}
                  >
                    <RotateCcw className="h-4 w-4" />
                    {t('refund.open')}
                  </Button>
                )}
                {/* Total */}
                <span className="order-first flex w-full items-baseline justify-between gap-3 whitespace-nowrap text-xl font-bold tabular-nums text-gray-900 sm:order-none sm:ms-auto sm:w-auto">
                  <span className="text-sm font-medium text-gray-500 sm:hidden">{t('payment.total')}</span>
                  {isMergedBill(selectedOrder) ? (
                    <span className="flex flex-col items-end leading-tight">
                      <span className="text-xs font-medium text-gray-500">{t('bill_merge.combined_total')}</span>
                      <span>{formatCurrency(selectedOrderTotals.roundedTotal)}</span>
                    </span>
                  ) : (
                    formatCurrency(selectedOrder.rounded_total)
                  )}
                </span>
              </div>
            </div>
          </>
        )}
        </SheetContent>
      </Sheet>
      {showPaymentDialog && selectedOrder && (
        <PaymentDialog
          onClose={() => setShowPaymentDialog(false)}
          grandTotal={selectedOrderTotals.grandTotal}
          invoice={selectedOrder.name}
          customer={selectedOrder.customer}
          posProfile={posStore.posProfile?.name || ''}
          table={selectedOrder.restaurant_table || null}
          tableLabel={shortTableLabel(getOrderTableLabel(selectedOrder)) || null}
          cashier={posStore.posProfile?.cashier || ''}
          owner={posStore.posProfile?.cashier || ''}
          fetchOrders={fetchOrders}
          clearSelectedOrder={clearSelectedOrder}
          discountPercentage={selectedOrder.additional_discount_percentage}
          discountAmount={selectedOrder.discount_amount}
          printFormat={resolvePrintFormat(selectedOrder, posStore.posProfile?.print_format)}
        />
      )}
      {selectedOrder && (
        <RefundDialog
          open={showRefundDialog}
          invoice={selectedOrder.name}
          onOpenChange={setShowRefundDialog}
          onRefundCreated={handleRefundCreated}
          onPrintRefund={handlePrintRefund}
        />
      )}
      {selectedOrder && (
        <BillMergeDialog
          open={showMergeDialog}
          onOpenChange={setShowMergeDialog}
          invoiceName={selectedOrder.name}
          onConfirm={handleMergeBill}
        />
      )}
      {selectedOrder && (
        <BillSplitDialog
          open={showSplitDialog}
          onOpenChange={setShowSplitDialog}
          invoiceName={selectedOrder.name}
          items={selectedOrderItems}
          sourceCustomer={
            selectedOrder.customer
              ? { id: selectedOrder.customer, name: selectedOrder.customer, phone: selectedOrder.mobile_number }
              : null
          }
          onConfirm={handleSplitBill}
        />
      )}
    </div>
  );
};
