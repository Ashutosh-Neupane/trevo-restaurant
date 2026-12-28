import { Button } from '@trevo/ui';
import { useEffect, useMemo, useState, type CSSProperties } from 'react'
import { formatCurrency } from '@trevo/core'
import { Check, ChevronUp, Minus, Plus, Receipt, RotateCcw, ShoppingBag, X } from 'lucide-react'
import { useOrderingSession } from '../hooks/useOrderingSession'
import type { MenuItem, OrderingContext } from '../lib/api'
import { shortTable } from '../lib/api'
import MenuBrowser, { type Dish } from '../menu/MenuBrowser'
import RestaurantHeader from '../menu/RestaurantHeader'
import PendingBanner from './shared/PendingBanner'

interface LayoutProps {
  initialContext?: OrderingContext
}

function toDish(item: MenuItem): Dish {
  return {
    item: item.item,
    name: item.item_name,
    rate: item.rate,
    course: item.course_label || item.course || 'Other',
    image: item.item_image,
    food_type: item.food_type ?? null,
    prep_time: item.prep_time ?? null,
    description: item.description ?? null,
    special: item.special_dish,
  }
}

/** Phone ordering from a table or pickup QR: browse, add to cart, place order, ask for the bill. */
function MobileQRLayout({ initialContext }: LayoutProps) {
  const {
    context,
    menu,
    menuInfo,
    order,
    cart,
    loading,
    submitting,
    error,
    billRequested,
    paymentRequest,
    payingOnline,
    addToCart,
    decrementCart,
    submitCart,
    handleRequestBill,
    payOnline,
    resetSession,
    cartItems,
    cartCount,
    cartTotal,
    pending,
    cancelPending,
    dismissPending,
  } = useOrderingSession(initialContext)
  const [cartOpen, setCartOpen] = useState(false)
  const [confirmReset, setConfirmReset] = useState(false)

  // Escape closes the cart sheet or the start-over question, like any dialog.
  useEffect(() => {
    if (!cartOpen && !confirmReset) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return
      setCartOpen(false)
      setConfirmReset(false)
    }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [cartOpen, confirmReset])

  const byCode = useMemo(() => Object.fromEntries(menu.map((m) => [m.item, m])), [menu])
  const dishes = useMemo(() => menu.map(toDish), [menu])

  if (loading) {
    return (
      <div className="flex min-h-screen items-center justify-center" role="status" aria-label="Loading menu">
        <div className="h-8 w-8 animate-spin rounded-full border-4 border-primary border-t-transparent" />
      </div>
    )
  }

  if (error && !context) {
    return (
      <div className="flex min-h-screen flex-col items-center justify-center gap-2 p-8 text-center">
        <p className="text-lg font-semibold">Can't open ordering</p>
        <p className="text-sm text-muted-foreground">{error}</p>
      </div>
    )
  }

  // `source` (not the absence of a table) is the authoritative signal for
  // pickup mode — set server-side, never guessed from context.table.
  const isPickup = context?.source === 'QR Pickup'
  const caps = context?.capabilities
  const hasOrder = !!order && order.items.length > 0

  async function placeOrder() {
    await submitCart()
    setCartOpen(false)
  }

  const quantityControl = (dish: Dish) => {
    const qty = cart[dish.item]?.qty ?? 0
    const item = byCode[dish.item]
    if (!item) return null
    if (!qty) {
      return (
        <Button variant="outline" size="sm" type="button"
          onClick={() => addToCart(item)}
          className="w-full border-primary bg-white font-semibold tracking-wide text-primary shadow-sm hover:bg-primary-50 hover:text-primary-700"
          aria-label={`Add ${dish.name}`}
        >
          ADD
        </Button>
      )
    }
    return (
      <div className="flex w-full items-center justify-between rounded-lg bg-primary text-primary-foreground shadow-md">
        <Button variant="ghost" size="icon" type="button" onClick={() => decrementCart(dish.item)} className="text-primary-foreground hover:bg-white/15 hover:text-primary-foreground active:bg-white/25" aria-label={`Remove one ${dish.name}`}>
          <Minus className="h-4 w-4" />
        </Button>
        <span key={qty} className="animate-pop inline-block min-w-4 text-center text-sm font-semibold tabular-nums">
          {qty}
        </span>
        <Button variant="ghost" size="icon" type="button" onClick={() => addToCart(item)} className="text-primary-foreground hover:bg-white/15 hover:text-primary-foreground active:bg-white/25" aria-label={`Add one more ${dish.name}`}>
          <Plus className="h-4 w-4" />
        </Button>
      </div>
    )
  }

  return (
    <div className="mx-auto min-h-screen max-w-2xl bg-background pb-32">
      <RestaurantHeader
        name={menuInfo.restaurant?.name || context?.restaurant || 'Order'}
        tagline={menuInfo.restaurant?.tagline}
        logo={menuInfo.restaurant?.logo}
        badge={
          <span className="inline-flex items-center gap-1 rounded-full bg-white/20 px-2.5 py-0.5 text-sm font-semibold">
            {isPickup ? (
              <>
                <ShoppingBag className="h-3.5 w-3.5" /> Pickup order
              </>
            ) : (
              <>Table {shortTable(context?.table, context?.restaurant)}</>
            )}
          </span>
        }
        action={
          <Button variant="ghost" size="icon" type="button"
            onClick={() => setConfirmReset(true)}
            className="rounded-full bg-white/15 text-white hover:bg-white/25 hover:text-white"
            aria-label="Start over"
            title="Start over"
          >
            <RotateCcw className="h-4 w-4" />
          </Button>
        }
      />

      {error && <div className="mx-4 mt-3 rounded-xl bg-destructive/10 p-3 text-sm text-destructive" role="alert">{error}</div>}

      {pending && <PendingBanner pending={pending} onCancel={cancelPending} onDismiss={dismissPending} />}

      {hasOrder && (
        <section className="animate-rise mx-4 mt-4 rounded-2xl border bg-card p-4 shadow-sm">
          <div className="flex items-center justify-between">
            <h2 className="flex items-center gap-2 text-sm font-semibold">
              <Receipt className="h-4 w-4 text-primary" aria-hidden="true" /> Your order
            </h2>
            <span className="inline-flex items-center gap-1.5 rounded-full bg-primary-50 px-2.5 py-1 text-sm font-medium text-primary-700 transition-colors duration-200">
              <span className="h-1.5 w-1.5 rounded-full bg-primary-500" aria-hidden="true" />
              {order!.billed ? 'Billed' : 'Sent to kitchen'}
            </span>
          </div>
          {isPickup && order!.pickup_code && (
            <p className="mt-3 rounded-xl bg-muted p-2 text-center text-sm">
              Pickup code <span className="font-display text-lg font-bold tracking-wider">{order!.pickup_code}</span>
            </p>
          )}
          <ul className="mt-3 space-y-1.5 text-sm">
            {order!.items.map((row, idx) => (
              <li key={`${row.item_code}-${idx}`} className="flex justify-between gap-3">
                <span className="min-w-0 truncate">
                  <span className="tabular-nums text-muted-foreground">{row.qty} × </span>
                  {row.item_name}
                </span>
                <span className="tabular-nums">{formatCurrency(row.amount)}</span>
              </li>
            ))}
          </ul>
          <div className="mt-3 flex justify-between border-t pt-3 text-sm font-semibold">
            <span>Total</span>
            <span className="tabular-nums">{formatCurrency(order!.grand_total)}</span>
          </div>
          <div className="mt-3 grid grid-cols-2 gap-2">
            {!isPickup && caps?.request_bill_enabled && !order!.billed && (
              <Button variant="outline" type="button"
                className="rounded-xl"
                disabled={billRequested}
                onClick={handleRequestBill}
              >
                {billRequested ? (
                  <>
                    Bill requested <Check className="ms-1 h-4 w-4" aria-hidden="true" />
                  </>
                ) : (
                  'Ask for the bill'
                )}
              </Button>
            )}
            {caps?.customer_payment_enabled && !order!.billed && (
              <Button type="button"
                className="rounded-xl font-semibold"
                disabled={payingOnline}
                onClick={payOnline}
              >
                {payingOnline ? 'Starting payment…' : 'Pay online'}
              </Button>
            )}
          </div>
          {paymentRequest && !paymentRequest.payment_url && (
            <p className="mt-2 text-sm text-muted-foreground">
              Payment request created ({formatCurrency(paymentRequest.amount)}). A staff member will help you pay.
            </p>
          )}
        </section>
      )}

      <MenuBrowser
        dishes={dishes}
        courses={menuInfo.courses}
        renderAction={quantityControl}
        showImages={caps?.show_item_images ?? true}
        showDescriptions={caps?.show_item_descriptions ?? true}
      />

      {/* Cart bar */}
      {cartCount > 0 && !cartOpen && (
        <div className="animate-bar-in fixed inset-x-0 bottom-0 z-30 mx-auto max-w-2xl p-3 pb-[max(0.75rem,env(safe-area-inset-bottom))]">
          <Button size="auto" type="button"
            onClick={() => setCartOpen(true)}
            className="w-full justify-between rounded-2xl px-4 py-3.5 shadow-xl"
          >
            <span className="flex items-center gap-3 text-left">
              <span
                key={cartCount}
                className="animate-pop flex h-9 min-w-9 items-center justify-center rounded-xl bg-white/20 px-2 text-sm font-bold tabular-nums"
                aria-hidden="true"
              >
                {cartCount}
              </span>
              <span>
                <span className="block text-sm opacity-90">
                  {cartCount} item{cartCount > 1 ? 's' : ''}
                </span>
                <span className="font-semibold tabular-nums">{formatCurrency(cartTotal)}</span>
              </span>
            </span>
            <span className="flex items-center gap-1 font-semibold">
              View cart <ChevronUp className="h-4 w-4" aria-hidden="true" />
            </span>
          </Button>
        </div>
      )}

      {/* Cart sheet */}
      {cartOpen && (
        <div className="animate-overlay-in fixed inset-0 z-40 flex items-end justify-center bg-black/50 backdrop-blur-[2px]" onClick={() => setCartOpen(false)}>
          <div
            role="dialog"
            aria-modal="true"
            aria-label="Your cart"
            className="animate-sheet-up max-h-[85dvh] w-full max-w-2xl overflow-y-auto overscroll-contain rounded-t-3xl bg-background px-5 pb-[max(1.25rem,env(safe-area-inset-bottom))] pt-2 shadow-xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="mx-auto mb-3 h-1.5 w-10 rounded-full bg-gray-300" aria-hidden="true" />
            <div className="flex items-center justify-between">
              <h2 className="font-display text-xl font-semibold">Your cart</h2>
              <Button variant="secondary" size="icon" type="button" onClick={() => setCartOpen(false)} aria-label="Close cart" className="rounded-full">
                <X className="h-4 w-4" />
              </Button>
            </div>
            <ul className="mt-4 divide-y">
              {cartItems.map((entry, i) => (
                <li key={entry.item.item} className="animate-rise flex items-center gap-3 py-3" style={{ '--i': i } as CSSProperties}>
                  <div className="min-w-0 flex-1">
                    <p className="line-clamp-2 font-medium leading-snug">{entry.item.item_name}</p>
                    <p className="text-sm tabular-nums text-muted-foreground">{formatCurrency(entry.item.rate * entry.qty)}</p>
                  </div>
                  <div className="w-28">{quantityControl(toDish(entry.item))}</div>
                </li>
              ))}
            </ul>
            <div className="mt-2 flex justify-between border-t pt-3 font-semibold">
              <span>To pay</span>
              <span key={cartTotal} className="animate-pop inline-block origin-right tabular-nums">{formatCurrency(cartTotal)}</span>
            </div>
            <Button size="lg" type="button"
              onClick={placeOrder}
              disabled={submitting || cartCount === 0}
              className="mt-4 w-full rounded-2xl font-semibold"
            >
              {submitting ? 'Placing order…' : 'Place order'}
            </Button>
            <p className="mt-2 text-center text-sm text-muted-foreground">
              {isPickup ? "We'll start cooking once you place the order." : 'Your order goes straight to the kitchen.'}
            </p>
          </div>
        </div>
      )}

      {/* Start-over confirmation (no browser confirm dialogs) */}
      {confirmReset && (
        <div className="animate-overlay-in fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-6 backdrop-blur-[2px]" onClick={() => setConfirmReset(false)}>
          <div role="alertdialog" aria-modal="true" aria-label="Start over" className="animate-dialog-in w-full max-w-sm rounded-2xl bg-background p-5 shadow-xl" onClick={(e) => e.stopPropagation()}>
            <p className="font-semibold">Start over?</p>
            <p className="mt-1 text-sm text-muted-foreground">Your cart will be cleared. Orders already placed stay with the restaurant.</p>
            <div className="mt-4 grid grid-cols-2 gap-2">
              <Button variant="outline" type="button" className="rounded-xl" onClick={() => setConfirmReset(false)}>
                Keep ordering
              </Button>
              <Button variant="destructive" type="button"
                className="rounded-xl font-semibold"
                onClick={() => {
                  setConfirmReset(false)
                  resetSession()
                }}
              >
                Start over
              </Button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}

export default MobileQRLayout
