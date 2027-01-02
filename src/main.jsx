import './index.css'
import { PORTAL } from './ads.js'
import { handheld, holdWide, inFrame } from './wide.js'

/* On a game site the page around the game must not scroll along: lists in the game still do. */
const scrolls = (el) => {
  for (; el && el !== document.body; el = el.parentElement) {
    if ((el.scrollHeight > el.clientHeight || el.scrollWidth > el.clientWidth) && /auto|scroll/.test(getComputedStyle(el).overflow)) return true
  }
  return false
}
window.addEventListener('wheel', (e) => { if (!scrolls(e.target)) e.preventDefault() }, { passive: false })
window.addEventListener('keydown', (e) => {
  if (e.code === 'Space' && !e.target.closest?.('button, input, a')) e.preventDefault()
})

/* game sites turn the phone by themselves */
if (handheld && !inFrame && !PORTAL) holdWide()
else import('./start.jsx')
