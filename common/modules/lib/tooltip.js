import { COMMON } from '@/modules/bridge.js'
import DOMPurify from 'dompurify'
import { marked } from 'marked'

/** @type {MutationObserver} */
const observer = new MutationObserver(update)
/** @type {string} */
const SELECTOR = '[data-toggle="tooltip"]'
/** @type {number} Space between the arrow tip and the target */
const SPACING = 5
/** @type {number} Minimum space from the edge of the area */
const EDGE = 8
/** @type {number} */
const SHOW_DELAY = 200
/** @type {number} */
const LEAVE_TIME = 250
/** @type {Record<string, string[]>} Sides to try in order for each placement */
const SIDES = {
  top: ['top', 'bottom', 'right', 'left'],
  bottom: ['bottom', 'top', 'right', 'left'],
  left: ['left', 'right', 'top', 'bottom'],
  right: ['right', 'left', 'top', 'bottom']
}

/** @type {boolean} */
const isMac = COMMON.getPlatformInfo().platform === 'darwin'
/** @type {Record<string, string>} Display labels for shortcut keys */
const KEY_LABELS = {
  alt: isMac ? '⌥' : 'Alt',
  option: '⌥',
  ctrl: isMac ? '⌃' : 'Ctrl',
  control: isMac ? '⌃' : 'Ctrl',
  meta: isMac ? '⌘' : 'Win',
  cmd: '⌘',
  shift: isMac ? '⇧' : 'Shift',
  escape: 'Esc',
  ' ': 'Space',
  space: 'Space',
  backquote: '`',
  minus: '-',
  equal: '=',
  bracketleft: '[',
  bracketright: ']',
  backslash: '\\',
  semicolon: ';',
  quote: "'",
  comma: ',',
  period: '.',
  slash: '/',
  arrowleft: '←',
  arrowright: '→',
  arrowup: '↑',
  arrowdown: '↓'
}

/** @type {HTMLElement} */
let tooltip
/** @type {HTMLElement} */
let text
/** @type {HTMLElement} */
let keys
/** @type {HTMLElement} */
let arrow
/** @type {HTMLElement|undefined} The element the tooltip is showing for */
let anchor
/** @type {HTMLElement|undefined} The element waiting on the hover delay */
let pending
/** @type {Element|undefined} Hidden by a click or Escape until the pointer leaves */
let suppressed
/** @type {'hover'|'focus'|undefined} */
let shownBy
/** @type {ReturnType<typeof setTimeout>|undefined} */
let showTimer
/** @type {ReturnType<typeof setTimeout>|undefined} */
let leaveTimer
/** @type {boolean} */
let lastTouch = false

/**
 * Creates the shared tooltip element on first use.
 * @returns {HTMLElement} The tooltip element.
 */
function getTooltip() {
  if (tooltip) return tooltip
  tooltip = document.createElement('div')
  tooltip.className = 'tooltip'
  tooltip.setAttribute('role', 'tooltip')
  // Popover puts it in the top layer, above modals.
  if ('popover' in HTMLElement.prototype) tooltip.popover = 'manual'
  text = document.createElement('div')
  text.className = 'tooltip-text'
  keys = document.createElement('span')
  keys.className = 'tooltip-keys'
  arrow = document.createElement('span')
  arrow.className = 'tooltip-arrow'
  tooltip.addEventListener('animationend', event => { if (event.animationName === 'tooltip-out') close() })
  document.body.append(tooltip)
  return tooltip
}

/**
 * Converts Markdown to sanitized HTML.
 * @param {string} title The tooltip text.
 * @returns {string} The HTML.
 */
function toHTML(title) {
  // Treat a typed \n as a line break.
  const html = marked.parse(title.replace(/\\n/g, '\n'), { async: false, breaks: true, gfm: true })
  return DOMPurify.sanitize(html, {
    ALLOWED_TAGS: ['p', 'br', 'strong', 'b', 'em', 'i', 'u', 's', 'del', 'code', 'kbd', 'mark', 'ul', 'ol', 'li'],
    ALLOWED_ATTR: []
  })
}

/**
 * Builds the key caps for a shortcut like 'Alt+ArrowLeft'.
 * @param {string} [shortcut] The shortcut text.
 * @returns {HTMLElement[]} One kbd element per key.
 */
function shortcutKeys(shortcut) {
  if (!shortcut?.trim()) return []
  return shortcut.split(/\s*\+\s*(?=.)/).map(name => {
    const key = document.createElement('kbd')
    key.className = 'tooltip-key'
    key.textContent = KEY_LABELS[name.toLowerCase()] || name.match(/^(?:Key|Digit|Numpad)(.)$/)?.[1] || name
    // Single symbols get a larger font.
    if (/^[^\p{L}\p{N}]$/u.test(key.textContent)) key.classList.add('tooltip-key-symbol')
    return key
  })
}

/**
 * Fills the tooltip from the anchor's attributes.
 * @returns {boolean} False when the anchor has nothing to show.
 */
function render() {
  const title = (anchor.dataset.title ?? anchor.getAttribute('aria-label'))?.trim() || ''
  if (!title || !anchor.matches(SELECTOR)) return false
  const shortcut = shortcutKeys(anchor.dataset.shortcut)
  text.innerHTML = toHTML(title)
  keys.replaceChildren(...shortcut)
  tooltip.replaceChildren(...[text, shortcut.length && keys, arrow].filter(Boolean))
  return true
}

/**
 * Gets the areas the tooltip can be placed in, nearest first.
 * @returns {{ top: number, right: number, bottom: number, left: number }[]}
 */
function boundaries() {
  const view = { top: 0, right: document.documentElement.clientWidth, bottom: document.documentElement.clientHeight, left: 0 }
  const areas = []
  for (let element = anchor.parentElement; element && element !== document.body; element = element.parentElement) {
    const style = getComputedStyle(element)
    if (style.overflowX === 'visible' && style.overflowY === 'visible') continue
    // Scroll areas without a background can be overlapped.
    if (style.backgroundImage === 'none' && /^transparent$|^rgba\(.*,\s*0\)$/.test(style.backgroundColor)) continue
    const rect = element.getBoundingClientRect()
    const left = rect.left + element.clientLeft
    const top = rect.top + element.clientTop
    areas.push({ top: Math.max(top, view.top), right: Math.min(left + element.clientWidth, view.right), bottom: Math.min(top + element.clientHeight, view.bottom), left: Math.max(left, view.left) })
  }
  areas.push(view)
  return areas
}

/** Positions the tooltip next to the anchor. */
function place() {
  const rect = (anchor.querySelector('[data-tooltip-anchor]') || anchor).getBoundingClientRect()
  const width = tooltip.offsetWidth
  const height = tooltip.offsetHeight
  // The arrow and radius scale with the UI, so they are measured.
  const reach = arrow.offsetWidth * Math.SQRT1_2
  const tip = parseFloat(getComputedStyle(arrow).borderBottomRightRadius) || 0
  const gap = reach - 1 - tip * (Math.SQRT2 - 1) + SPACING
  // Keep the arrow off the rounded corners.
  const inset = reach + (parseFloat(getComputedStyle(tooltip).borderTopLeftRadius) || 0)
  const vertical = side => side === 'top' || side === 'bottom'
  const space = (area, side) => ({
    top: rect.top - area.top,
    bottom: area.bottom - rect.bottom,
    left: rect.left - area.left,
    right: area.right - rect.right
  })[side] - EDGE
  const fits = (area, side) => vertical(side)
    ? space(area, side) >= gap + height && area.right - area.left - 2 * EDGE >= width
    : space(area, side) >= gap + width && area.bottom - area.top - 2 * EDGE >= height
  const order = SIDES[anchor.dataset.placement?.split('-')[0]] || SIDES.top
  const areas = boundaries()
  // Try the preferred axis first.
  let area, side
  for (const sides of [order.slice(0, 2), order]) {
    for (area of areas) {
      side = sides.find(side => fits(area, side))
      if (side) break
    }
    if (side) break
  }
  side ||= order.reduce((best, side) => space(area, side) > space(area, best) ? side : best)
  const clamp = (value, min, max) => Math.max(min, Math.min(value, max))
  const fit = (center, size, start, end) => {
    const near = Math.min(inset, size / 2)
    const far = Math.max(size - inset, size / 2)
    return clamp(center - size / 2, Math.min(start + EDGE, Math.max(center - near, start)), Math.max(end - EDGE - size, Math.min(center - far, end - size)))
  }

  let x, y, arrowOffset
  if (vertical(side)) {
    x = fit(rect.left + rect.width / 2, width, area.left, area.right)
    y = side === 'top' ? rect.top - gap - height : rect.bottom + gap
    arrowOffset = clamp(rect.left + rect.width / 2 - x, Math.min(inset, width / 2), Math.max(width - inset, width / 2))
  } else {
    x = side === 'left' ? rect.left - gap - width : rect.right + gap
    y = fit(rect.top + rect.height / 2, height, area.top, area.bottom)
    arrowOffset = clamp(rect.top + rect.height / 2 - y, Math.min(inset, height / 2), Math.max(height - inset, height / 2))
  }
  tooltip.dataset.side = side
  tooltip.style.translate = `${Math.round(x)}px ${Math.round(y)}px`
  tooltip.style.setProperty('--arrow-offset', `${Math.round(arrowOffset)}px`)
}

/**
 * Checks if the anchor can show a tooltip.
 * @param {HTMLElement} target
 * @returns {boolean}
 */
function canShow(target) {
  if (!target.isConnected) return false
  return target.dataset.tooltips === 'on' || !target.closest('[data-tooltips="off"]')
}

/**
 * Shows the tooltip for an anchor.
 * @param {HTMLElement} target
 * @param {'hover'|'focus'} by What opened it.
 */
function show(target, by) {
  clearTimeout(showTimer)
  pending = undefined
  if (!canShow(target)) return
  if (anchor !== target) hide()
  const opening = !anchor
  anchor = target
  shownBy = by
  getTooltip()
  if (!render()) return hide()
  if (opening) {
    // Cancel a running fade out.
    clearTimeout(leaveTimer)
    tooltip.classList.remove('leaving')
    tooltip.classList.add('visible')
    if (tooltip.popover && !tooltip.matches(':popover-open')) tooltip.showPopover()
    observer.observe(anchor, { attributes: true, attributeFilter: ['data-title', 'aria-label', 'data-shortcut', 'data-placement', 'data-toggle'] })
  }
  place()
}

/** Hides the tooltip and cancels any pending one. */
function hide() {
  clearTimeout(showTimer)
  pending = undefined
  if (!anchor) return
  observer.disconnect()
  anchor = undefined
  shownBy = undefined
  clearTimeout(leaveTimer)
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) return close()
  tooltip.classList.add('leaving')
  leaveTimer = setTimeout(close, LEAVE_TIME)
}

/** Removes the tooltip after it fades out. */
function close() {
  tooltip.classList.remove('visible', 'leaving')
  if (tooltip.popover && tooltip.matches(':popover-open')) tooltip.hidePopover()
}

/** Re-renders when the anchor's attributes change. */
function update() {
  if (!anchor) return
  if (render()) place()
  else hide()
}

/**
 * Starts the hover delay for an anchor.
 * @param {HTMLElement} target
 */
function schedule(target) {
  clearTimeout(showTimer)
  pending = target
  showTimer = setTimeout(() => show(target, 'hover'), SHOW_DELAY)
}

document.addEventListener('pointerover', event => {
  if (event.pointerType === 'touch') return
  const target = event.target.closest?.(SELECTOR)
  if (target && (target === anchor || target === pending || target === suppressed)) return
  suppressed = undefined
  if (shownBy !== 'focus') hide()
  if (target) schedule(target)
}, true)

// Show again after a scroll or blur if still hovering.
document.addEventListener('pointermove', event => {
  if (event.pointerType === 'touch' || anchor || pending) return
  const target = event.target.closest?.(SELECTOR)
  if (target && target !== suppressed) schedule(target)
}, { capture: true, passive: true })

document.addEventListener('pointerout', event => {
  if (!event.relatedTarget && shownBy !== 'focus') hide()
}, true)

// A click hides the tooltip until the pointer leaves.
document.addEventListener('pointerdown', event => {
  lastTouch = event.pointerType === 'touch'
  if (!lastTouch) suppressed = event.target.closest?.(SELECTOR) || undefined
  hide()
}, true)

document.addEventListener('focusin', event => {
  const target = event.target.closest?.(SELECTOR)
  if (target && !lastTouch && event.target.matches(':focus-visible')) show(target, 'focus')
}, true)

document.addEventListener('focusout', () => {
  if (shownBy === 'focus') hide()
}, true)

document.addEventListener('keydown', event => {
  lastTouch = false
  if (event.key !== 'Escape') return
  // Escape hides it until the pointer leaves.
  if (anchor && shownBy === 'hover') suppressed = anchor
  hide()
}, true)

document.addEventListener('dragstart', hide, true)
window.addEventListener('scroll', hide, { capture: true, passive: true })
window.addEventListener('wheel', hide, { capture: true, passive: true })
window.addEventListener('resize', hide)
window.addEventListener('blur', hide)
