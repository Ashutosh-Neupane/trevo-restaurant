import * as React from "react"
import { cn } from "../lib/cn"

const FADE = "2rem"

/**
 * Horizontal scroll hint: returns a ref plus a mask style that softly fades the
 * edge(s) that still have more content, so a row never looks cut off by accident.
 * Also scrolls the active item (data-state="active" | "on" | aria-selected | aria-pressed=true) into view.
 */
export function useScrollFade<T extends HTMLElement>(external?: React.Ref<T>) {
  const ref = React.useRef<T | null>(null)
  const [edge, setEdge] = React.useState({ start: false, end: false })

  const setRef = React.useCallback(
    (node: T | null) => {
      ref.current = node
      if (typeof external === "function") external(node)
      else if (external) (external as React.MutableRefObject<T | null>).current = node
    },
    [external]
  )

  React.useEffect(() => {
    const el = ref.current
    if (!el) return
    const update = () => {
      const rtl = getComputedStyle(el).direction === "rtl"
      const max = el.scrollWidth - el.clientWidth
      const pos = Math.abs(el.scrollLeft)
      const atStart = pos <= 1
      const atEnd = pos >= max - 1
      setEdge((prev) => {
        const next = max <= 1 ? { start: false, end: false } : { start: rtl ? !atEnd : !atStart, end: rtl ? !atStart : !atEnd }
        return prev.start === next.start && prev.end === next.end ? prev : next
      })
    }
    const reveal = () => {
      const active = el.querySelector<HTMLElement>('[data-state="active"],[data-state="on"],[aria-selected="true"],[aria-pressed="true"]')
      if (!active || el.scrollWidth <= el.clientWidth) return
      const left = active.offsetLeft - el.offsetLeft
      const right = left + active.offsetWidth
      const pad = 40
      if (left - pad < el.scrollLeft) el.scrollTo({ left: Math.max(0, left - pad) })
      else if (right + pad > el.scrollLeft + el.clientWidth) el.scrollTo({ left: right + pad - el.clientWidth })
    }
    update()
    reveal()
    el.addEventListener("scroll", update, { passive: true })
    const ro = new ResizeObserver(update)
    ro.observe(el)
    Array.from(el.children).forEach((c) => ro.observe(c))
    const mo = new MutationObserver(() => {
      reveal()
      update()
    })
    mo.observe(el, { attributes: true, subtree: true, childList: true, attributeFilter: ["data-state", "aria-selected", "aria-pressed"] })
    return () => {
      el.removeEventListener("scroll", update)
      ro.disconnect()
      mo.disconnect()
    }
  }, [])

  const mask = `linear-gradient(to right, ${edge.start ? "transparent 0, #000 " + FADE : "#000 0"}, ${edge.end ? "#000 calc(100% - " + FADE + "), transparent 100%" : "#000 100%"})`
  const style: React.CSSProperties = edge.start || edge.end ? { WebkitMaskImage: mask, maskImage: mask } : {}
  return { ref: setRef, style }
}

type ScrollFadeProps = React.HTMLAttributes<HTMLElement> & { as?: "div" | "nav" | "ul" }

/** A row that scrolls sideways (no visible scrollbar) with a soft fade on any edge that has more content. */
const ScrollFade = React.forwardRef<HTMLElement, ScrollFadeProps>(({ as: Tag = "div", className, style, ...props }, forwarded) => {
  const { ref, style: fade } = useScrollFade<HTMLElement>(forwarded)
  const T = Tag as React.ElementType
  return (
    <T
      ref={ref}
      className={cn("flex max-w-full overflow-x-auto overscroll-x-contain [scrollbar-width:none] [&::-webkit-scrollbar]:hidden", className)}
      style={{ ...fade, ...style }}
      {...props}
    />
  )
})
ScrollFade.displayName = "ScrollFade"

export { ScrollFade }
