/* Phones and tablets: the game is always wide, however the device is held.
   Most browsers do not let a page turn the screen (none on iPhone), so the game runs in a frame as wide as the long side
   of the screen, and while the device is upright that frame is turned a quarter. Everything in it, from the layout to
   the fingers on the buttons, sees an ordinary wide screen, and turning the device does not start the game again. */
const ID = 'wide-screen'

/* true in the frame itself */
export const inFrame = window.frameElement?.id === ID
export const handheld = window.matchMedia('(pointer: coarse)').matches || /Android|iPhone|iPad|iPod/i.test(navigator.userAgent)

export function holdWide() {
  const frame = document.createElement('iframe')
  /* not the very same address: browsers refuse a page inside itself */
  const url = new URL(window.location.href)
  url.searchParams.set('wide', '1')
  frame.id = ID
  frame.title = document.title
  frame.allow = 'fullscreen; autoplay'
  frame.src = url.href
  Object.assign(frame.style, { position: 'fixed', left: '0', top: '0', border: '0', transformOrigin: '0 0', background: '#21130a' })

  /* notches and rounded corners are only known out here */
  const edge = document.createElement('div')
  edge.style.cssText = 'position:fixed;visibility:hidden;pointer-events:none;padding:env(safe-area-inset-top) env(safe-area-inset-right) env(safe-area-inset-bottom) env(safe-area-inset-left)'

  const fit = () => {
    const w = window.innerWidth
    const h = window.innerHeight
    const upright = h > w
    frame.style.width = `${Math.max(w, h)}px`
    frame.style.height = `${Math.min(w, h)}px`
    frame.style.transform = upright ? `translateX(${w}px) rotate(90deg)` : 'none'
    const pad = getComputedStyle(edge)
    const inner = frame.contentDocument?.documentElement
    if (!inner) return
    inner.style.setProperty('--safe-l', upright ? pad.paddingTop : pad.paddingLeft)
    inner.style.setProperty('--safe-r', upright ? pad.paddingBottom : pad.paddingRight)
    inner.style.setProperty('--safe-b', upright ? pad.paddingLeft : pad.paddingBottom)
  }
  frame.addEventListener('load', () => {
    fit()
    frame.contentWindow.focus()
  })
  window.addEventListener('resize', fit)
  window.addEventListener('orientationchange', () => setTimeout(fit, 250))
  window.visualViewport?.addEventListener('resize', fit)
  document.body.append(edge, frame)
  fit()
}
