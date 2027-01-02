/**
 * Back (phone button or swipe, browser arrow) closes the open popup instead of leaving the page.
 *
 * Every open popup adds one step to the browser history, marked with how many popups are open.
 * Back then only takes that step away, and the popup on top closes. A popup closed with its own
 * button takes its step away again, so the next Back leaves the page as usual.
 * These steps stay on the same page, so Next.js does not get to see them: it would restore the page
 * and drop a refresh that is still running.
 */
const MARK = 'crmPopup'
const SETTLE = 50

export function createPopupBack(getWindow: () => Window = () => window) {
  /** The close function of every open popup, the one on top last */
  const open: { close: () => void }[] = []
  /** Popup steps in the history up to where the browser is now */
  let steps = 0
  /** Popup steps that exist, counting those Back went past */
  let made = 0
  let started = false
  /** Moving through the steps ourselves, until the browser reports it */
  let going: { to: number; timeout: ReturnType<typeof setTimeout> } | null = null
  /** A link was clicked: the page is about to change, so the history is left alone until it has */
  let leaving: ReturnType<typeof setTimeout> | null = null
  let timer: ReturnType<typeof setTimeout> | null = null
  let path = ''
  let href = ''

  const marked = () => Number(getWindow().history.state?.[MARK]) || 0

  /** Makes the history match the open popups. Waits a moment, so one popup replacing another counts as one change. */
  const settle = () => {
    if (timer) clearTimeout(timer)
    timer = setTimeout(() => {
      timer = null
      if (!started || going || leaving || steps === open.length) return
      const { history, location } = getWindow()
      href = location.href
      if (steps < open.length && steps === made) {
        while (steps < open.length) history.pushState({ [MARK]: ++steps }, '')
        made = steps
        return
      }
      // A popup that refused to close gets its old step back. Chrome would skip a new one, added without a touch on the page.
      const to = Math.min(open.length, made)
      going = { to, timeout: setTimeout(() => { going = null; steps = made = marked(); settle() }, 1000) }
      history.go(to - steps)
    }, SETTLE)
  }

  const onPop = (event: Event) => {
    const { history, location } = getWindow()
    const was = steps
    steps = going ? going.to : marked()
    made = Math.max(made, steps)
    // Another page: Next.js shows it, and pageShown() follows
    if (location.pathname !== path) return
    if (was !== steps && location.href === href) event.stopImmediatePropagation()
    if (going) {
      clearTimeout(going.timeout)
      going = null
      // A refresh of the page wipes the mark
      if (steps && !marked()) history.replaceState({ ...history.state, [MARK]: steps }, '')
    } else {
      // A popup may refuse, for example while it is saving. It is then still open, and settle() adds its step again.
      for (const popup of open.slice(steps).reverse()) popup.close()
    }
    settle()
  }

  const onClick = (event: MouseEvent) => {
    const link = (event.target as Element | null)?.closest?.('a[href]') as HTMLAnchorElement | null
    const { location } = getWindow()
    if (!link || event.button || event.metaKey || event.ctrlKey || event.shiftKey || (link.target && link.target !== '_self') || link.hasAttribute('download') || link.origin !== location.origin || link.pathname === location.pathname) return
    if (leaving) clearTimeout(leaving)
    leaving = setTimeout(() => { leaving = null; settle() }, 5000)
  }

  return {
    /** A popup opened. Returns what to call when it is gone. */
    opened(close: () => void) {
      const popup = { close }
      open.push(popup)
      settle()
      return () => { open.splice(open.indexOf(popup), 1); settle() }
    },
    /** The page with this address is on screen now */
    pageShown(pathname: string) {
      path = pathname
      href = getWindow().location.href
      steps = made = marked()
      if (going) { clearTimeout(going.timeout); going = null }
      if (leaving) { clearTimeout(leaving); leaving = null }
      settle()
    },
    start() {
      const win = getWindow()
      started = true
      // capture: before the listener of Next.js
      win.addEventListener('popstate', onPop, true)
      win.addEventListener('click', onClick, true)
      settle()
      return () => { started = false; win.removeEventListener('popstate', onPop, true); win.removeEventListener('click', onClick, true) }
    },
  }
}

export const popupBack = createPopupBack()
