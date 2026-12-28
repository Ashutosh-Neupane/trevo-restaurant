import { Button } from '@trevo/ui';
import { useMemo, useRef, useState } from 'react'
import { formatCurrency } from '@trevo/core'
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from '@trevo/ui'
import { useIdleReset } from '../hooks/useIdleReset'
import { useOrderingSession } from '../hooks/useOrderingSession'
import type { MenuItem, OrderingContext } from '../lib/api'
import { shortTable } from '../lib/api'

const IDLE_WARN_MS = 60000
const IDLE_RESET_GRACE_MS = 15000

const ALL_CATEGORY = '__all__'

interface LayoutProps {
  initialContext?: OrderingContext
}

/**
 * Large vertically-oriented self-service kiosk (McDonald's/Burger King
 * format): a standing customer facing a tall public screen.
 *
 * Layout: a left category rail for quick filtering, a large tap-to-add
 * product grid in the main area, and a bottom cart bar.
 *
 * Cart design choice: the cart bar starts collapsed (just count/total) and
 * expands to the full item list + Place Order button when tapped, rather
 * than being always-expanded. On a tall portrait screen an always-expanded
 * cart would either eat a large fixed chunk of the browsing area or force
 * the product grid to reflow awkwardly as items are added; a collapsed bar
 * keeps the maximum screen real estate for browsing (the primary activity)
 * while staying persistent and within a standing customer's thumb reach at
 * the bottom of the screen.
 */
function PortraitKioskLayout({ initialContext }: LayoutProps) {
  const {
    context,
    menu,
    order,
    cart,
    loading,
    submitting,
    error,
    billRequested,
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
  } = useOrderingSession(initialContext)

  const [selectedCategory, setSelectedCategory] = useState<string>(ALL_CATEGORY)
  const [cartExpanded, setCartExpanded] = useState(false)
  const [showIdleWarning, setShowIdleWarning] = useState(false)
  const idleResetTimerRef = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)

  function handleReset() {
    if (window.confirm('Start a new order? Current cart will be cleared.')) {
      resetSession()
    }
  }

  // Unattended-kiosk protection: warn after IDLE_WARN_MS of no interaction,
  // then reset after an additional IDLE_RESET_GRACE_MS if the guest doesn't
  // respond. Never fires mid-checkout — submitting/payingOnline gate both
  // the warning and the reset itself.
  useIdleReset(() => {
    if (submitting || payingOnline) return
    setShowIdleWarning(true)
    idleResetTimerRef.current = setTimeout(() => {
      setShowIdleWarning(false)
      if (!submitting && !payingOnline) {
        resetSession()
      }
    }, IDLE_RESET_GRACE_MS)
  }, IDLE_WARN_MS)

  function handleStillHere() {
    clearTimeout(idleResetTimerRef.current)
    setShowIdleWarning(false)
  }

  const categories = useMemo(() => {
    const seen = new Map<string, string>()
    for (const item of menu) {
      const key = item.course ?? ALL_CATEGORY
      if (key === ALL_CATEGORY) continue
      if (!seen.has(key)) {
        seen.set(key, item.course_label ?? item.course ?? 'Other')
      }
    }
    return Array.from(seen.entries()).map(([course, label]) => ({ course, label }))
  }, [menu])

  const visibleMenu = useMemo(() => {
    if (selectedCategory === ALL_CATEGORY) return menu
    return menu.filter((item) => (item.course ?? ALL_CATEGORY) === selectedCategory)
  }, [menu, selectedCategory])

  if (loading) {
    return (
      <div className="flex min-h-screen items-center justify-center text-muted-foreground">
        Loading menu…
      </div>
    )
  }

  if (error && !context) {
    return (
      <div className="flex min-h-screen items-center justify-center p-6 text-center text-destructive">
        {error}
      </div>
    )
  }

  return (
    <div className="flex min-h-screen flex-col pb-24">
      <header className="sticky top-0 z-10 flex items-center justify-between border-b bg-background/95 px-6 py-4 backdrop-blur">
        <h1 className="text-2xl font-semibold">
          {context?.table ? `Table ${shortTable(context.table, context.restaurant)}` : 'Order for Pickup'}
        </h1>
        <Button variant="outline" type="button"
          onClick={handleReset}
          className="text-muted-foreground"
        >
          New Order
        </Button>
      </header>

      {error && (
        <div className="mx-6 mt-3 rounded-md bg-destructive/10 p-3 text-sm text-destructive">{error}</div>
      )}

      {order && order.items.length > 0 && (
        <section className="mx-6 mt-4 rounded-lg border p-4">
          <h2 className="mb-2 text-sm font-medium text-muted-foreground">Your order so far</h2>
          <ul className="space-y-1 text-base">
            {order.items.map((row, idx) => (
              <li key={`${row.item_code}-${idx}`} className="flex justify-between">
                <span>{row.item_name} × {row.qty}</span>
                <span>{row.amount}</span>
              </li>
            ))}
          </ul>
          <div className="mt-2 flex justify-between border-t pt-2 text-base font-semibold">
            <span>Total</span>
            <span>{order.grand_total}</span>
          </div>
          {context?.capabilities.customer_payment_enabled && !order.billed && (
            <Button size="lg" type="button"
              className="mt-3 w-full"
              disabled={payingOnline}
              onClick={payOnline}
            >
              {payingOnline ? 'Starting payment…' : 'Pay Online'}
            </Button>
          )}
          {context?.capabilities.request_bill_enabled && !order.billed && (
            <Button variant="outline" size="lg" type="button"
              className="mt-3 w-full"
              disabled={billRequested}
              onClick={handleRequestBill}
            >
              {billRequested ? 'Bill requested — staff notified' : 'Request Bill'}
            </Button>
          )}
        </section>
      )}

      <div className="flex flex-1 gap-4 px-6 pt-4">
        <nav
          aria-label="Menu categories"
          className="flex w-40 shrink-0 flex-col gap-2 self-start rounded-lg border p-2"
        >
          <Button variant={selectedCategory === ALL_CATEGORY ? 'default' : 'ghost'} size="lg" type="button"
            onClick={() => setSelectedCategory(ALL_CATEGORY)}
            className="justify-start text-start"
          >
            All Items
          </Button>
          {categories.map((category) => (
            <Button variant={selectedCategory === category.course ? 'default' : 'ghost'} size="lg" type="button"
              key={category.course}
              onClick={() => setSelectedCategory(category.course)}
              className="justify-start text-start"
            >
              {category.label}
            </Button>
          ))}
        </nav>

        <section className="grid flex-1 grid-cols-2 gap-4 self-start">
          {visibleMenu.map((item) => (
            <MenuCard
              key={item.item}
              item={item}
              qtyInCart={cart[item.item]?.qty ?? 0}
              showImage={context?.capabilities.show_item_images ?? false}
              onAdd={() => addToCart(item)}
            />
          ))}
        </section>
      </div>

      {cartCount > 0 && (
        <div className="fixed inset-x-0 bottom-0 z-20 border-t bg-background shadow-lg">
          {cartExpanded && (
            <div className="max-h-[50vh] overflow-y-auto border-b p-4">
              <ul className="space-y-2 text-base">
                {cartItems.map((entry) => (
                  <li key={entry.item.item} className="flex items-center justify-between">
                    <span>{entry.item.item_name}</span>
                    <span className="flex items-center gap-3">
                      <Button variant="outline" size="icon" type="button"
                        onClick={() => decrementCart(entry.item.item)}
                        className="rounded-full text-base leading-none"
                        aria-label={`Remove one ${entry.item.item_name}`}
                      >
                        −
                      </Button>
                      {entry.qty}
                      <Button variant="outline" size="icon" type="button"
                        onClick={() => addToCart(entry.item)}
                        className="rounded-full text-base leading-none"
                        aria-label={`Add one more ${entry.item.item_name}`}
                      >
                        +
                      </Button>
                    </span>
                  </li>
                ))}
              </ul>
            </div>
          )}

          <div className="flex items-center gap-3 p-4">
            <Button variant="outline" size="auto" type="button"
              onClick={() => setCartExpanded((prev) => !prev)}
              className="flex-1 justify-between px-4 py-3 text-start"
              aria-expanded={cartExpanded}
            >
              <span className="text-base font-semibold">
                {cartCount} item{cartCount > 1 ? 's' : ''}
              </span>
              <span className="text-base font-semibold tabular-nums">{formatCurrency(cartTotal)}</span>
            </Button>
            <Button size="lg" type="button"
              onClick={submitCart}
              disabled={submitting}
              className="px-6"
            >
              {submitting ? 'Placing…' : 'Place Order'}
            </Button>
          </div>
        </div>
      )}

      <Dialog open={showIdleWarning} onOpenChange={(open) => !open && handleStillHere()}>
        <DialogContent onClose={handleStillHere}>
          <DialogHeader>
            <DialogTitle>Still there?</DialogTitle>
          </DialogHeader>
          <DialogFooter>
            <Button size="lg" type="button"
              onClick={handleStillHere}
              className="w-full"
            >
              I'm still here
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  )
}

function MenuCard({
  item,
  qtyInCart,
  showImage,
  onAdd,
}: {
  item: MenuItem
  qtyInCart: number
  showImage: boolean
  onAdd: () => void
}) {
  return (
    <Button variant="plain" size="auto" type="button"
      onClick={onAdd}
      className="flex-col items-stretch justify-start overflow-hidden rounded-xl border"
    >
      {showImage && item.item_image && (
        <img src={item.item_image} alt={item.item_name} className="h-48 w-full object-cover" />
      )}
      <div className="p-4">
        <div className="text-lg font-medium">{item.item_name}</div>
        <div className="mt-1 text-base text-muted-foreground tabular-nums">{formatCurrency(item.rate)}</div>
        {qtyInCart > 0 && (
          <div className="mt-2 text-sm font-semibold text-primary">In cart: {qtyInCart}</div>
        )}
      </div>
    </Button>
  )
}

export default PortraitKioskLayout
