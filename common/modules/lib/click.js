import { SUPPORTS } from '@/modules/support.js'
import { ANDROID, ELECTRON } from '@/modules/bridge.js'

let lastTapElement = null
let lastTapTarget = null
let lastTapCurrent = null
let lastHoverElement = null
let lastInteractionMethod = 'mouse'
let lastPointerType = 'mouse'
let lastTouchPosition = null
let contextSelectionRegion = null

const noop = _ => {}

/**
 * Gets the most recent interaction method used by the user.
 *
 * @returns {'mouse'|'touch'|'keyboard'|'dpad'} The last interaction method.
 */
export function getInteractionMethod() {
  return lastInteractionMethod
}

document.addEventListener('mousedown', () => (lastInteractionMethod = 'mouse'))
document.addEventListener('touchstart', () => (lastInteractionMethod = 'touch'), { passive: true })
document.addEventListener('pointermove', (e) => (lastPointerType = e.pointerType), true)
document.addEventListener('pointerdown', (e) => {
  lastPointerType = e.pointerType
  if (e.pointerType === 'touch') lastTouchPosition = { x: e.clientX, y: e.clientY }
  if (e.pointerType !== 'touch' || !lastTapCurrent || !e.target || lastTapCurrent.contains(e.target)) return
  const tappedElement = lastTapElement
  tappedElement?.(false)
  if (lastHoverElement !== tappedElement) lastHoverElement?.(false)
  lastTapElement = null
  lastHoverElement = null
  lastTapCurrent = null
  lastTapTarget = null
}, true)
document.addEventListener('focusin', (e) => {
  if (lastInteractionMethod !== 'dpad') return
  if (lastTapTarget !== e.target && (!lastTapCurrent || !e.target || !lastTapCurrent.contains(e.target))) {
    lastTapElement?.(false)
    lastTapElement = null
    lastHoverElement?.(false)
    lastHoverElement = null
    lastTapCurrent = null
    lastTapTarget = null
  }
})

document.addEventListener('pointercancel', (e) => {
  if (e.pointerType === 'touch') {
    // Dismiss hover when scrolling takes over but not for small movements.
    lastPointerType = 'touch'
    const hoveredElement = lastHoverElement
    lastHoverElement = null
    if (hoveredElement !== lastTapElement) hoveredElement?.(false)
    if (!lastTapElement) lastTapCurrent = null
  }
  if (lastTapTarget !== e.target && (!lastTapCurrent || !e.target || !lastTapCurrent.contains(e.target))) {
    lastTapElement?.(false)
    lastTapElement = null
    lastHoverElement?.(false)
    lastHoverElement = null
    lastTapCurrent = null
    lastTapTarget = null
  }
}, true)

// Dismiss hover previews when scrolling carousels
document.addEventListener('scroll', (e) => {
  if (lastPointerType !== 'touch' || !lastTouchPosition || !lastTapCurrent || !e.target?.contains(lastTapCurrent)) return
  const rect = lastTapCurrent.getBoundingClientRect()
  const bounds = e.target === document ? { left: 0, top: 0, right: window.innerWidth, bottom: window.innerHeight } : e.target.getBoundingClientRect()
  const visible = rect.right > Math.max(0, bounds.left) && rect.left < Math.min(window.innerWidth, bounds.right) && rect.bottom > Math.max(0, bounds.top) && rect.top < Math.min(window.innerHeight, bounds.bottom)
  if (visible && lastTapCurrent.contains(document.elementFromPoint(lastTouchPosition.x, lastTouchPosition.y))) return
  const tappedElement = lastTapElement
  tappedElement?.(false)
  if (lastHoverElement !== tappedElement) lastHoverElement?.(false)
  lastTapElement = null
  lastHoverElement = null
  lastTapCurrent = null
  lastTapTarget = null
}, { capture: true, passive: true })

// handles text selection/deselection
if (!SUPPORTS.isAndroid) {
  ELECTRON?.onSelectContextText?.(() => {
    if (!contextSelectionRegion?.isConnected) return
    const selection = window.getSelection()
    selection?.removeAllRanges()
    selection?.selectAllChildren(contextSelectionRegion)
  })
  document.addEventListener('contextmenu', (e) => {
    if (!ELECTRON?.showTextContextMenu || !e.target?.closest) return
    const textField = e.target.closest(`input:not(:is([type='button'], [type='submit'], [type='reset'], [type='checkbox'], [type='radio'], [type='range'], [type='color'], [type='file'], [type='image'])), textarea, [contenteditable]:not([contenteditable='false'])`)
    const selectionRegion = textField || e.target.closest('.select-text')
    if (!selectionRegion) return
    if (!textField) {
      const excludedTarget = e.target.closest(`a[href], button, input, label, select, option, summary, [role='button'], [role='menuitem'], [draggable='true'], [controls], .cursor-pointer, .cursor-grab, .touch-none, img, svg`)
      if (excludedTarget && selectionRegion.contains(excludedTarget) && excludedTarget !== selectionRegion) return
    }

    let hasSelection
    if (textField instanceof HTMLInputElement || textField instanceof HTMLTextAreaElement) {
      hasSelection = textField.selectionStart !== null && textField.selectionEnd > textField.selectionStart
    } else {
      const selection = window.getSelection()
      hasSelection = Boolean(selection?.toString().trim() && Array.from({ length: selection.rangeCount }, (_, index) => selection.getRangeAt(index)).some(range => range.intersectsNode(e.target)))
    }

    const editable = textField && !textField.matches(`:disabled, [readonly], [contenteditable='false']`)
    contextSelectionRegion = textField ? null : selectionRegion

    e.preventDefault()
    e.stopPropagation()
    ELECTRON.showTextContextMenu({
      editable: Boolean(editable),
      textField: Boolean(textField),
      hasSelection,
      canUndo: Boolean(editable && document.queryCommandEnabled('undo')),
      canRedo: Boolean(editable && document.queryCommandEnabled('redo'))
    })
  }, true)
}
document.addEventListener('pointerdown', (e) => {
  if (e.button !== 0 || !e.target?.closest) return
  const selectionRegion = e.target.closest('.select-text')
  const excludedTarget = e.target.closest(`a[href], button, input, label, select, option, summary, [role='button'], [role='menuitem'], [draggable='true'], [controls], .cursor-pointer, .cursor-grab, .touch-none, img, svg`)
  if (!selectionRegion || (excludedTarget && excludedTarget !== selectionRegion && selectionRegion.contains(excludedTarget))) {
    window.getSelection()?.removeAllRanges()
  }
}, true)

if (SUPPORTS.isAndroid) {
  document.addEventListener('touchstart', ANDROID.hideStatusBar, { passive: true })
} else {
  // don't focus what we can't even tab to, fixes function keys being used to focus.
  document.addEventListener('focusin', (e) => {
    if (['keyboard', 'dpad'].includes(lastInteractionMethod) && e.target.getAttribute('tabindex') === '-1' && !e.target.draggable) e.target.blur()
  }, true)
}
/** @typedef {{element: Element, x: number, y: number, inViewport: boolean}} ElementPosition  */

/**
 * Adds click event listener to the specified node.
 * @param {HTMLElement} node - The node to attach the click event listener to.
 * @param {Function} [cb=noop] - The callback function to be executed on click.
 */
export function click(node, cb = noop) {
  if (!node.hasAttribute('tabindex')) node.tabIndex = 0
  node.role = 'button'
  node.addEventListener('click', e => {
    e.stopPropagation()
    navigator.vibrate(15)
    cb(e)
  })
  node.addEventListener('pointerup', e => {
    e.stopPropagation()
  })
  node.addEventListener('pointerleave', e => {
    e.stopPropagation()
  })
  node.addEventListener('keydown', e => {
    if (e.key === 'Enter') {
      e.stopPropagation()
      cb(e)
    }
  })
}

/** @param {HTMLElement} node */
export function blockPointerEvents(node) {
  for (const type of ['click', 'pointerup', 'pointerleave']) {
    node.addEventListener(type, event => {
      event.stopPropagation()
      if (event.type === 'click') navigator.vibrate(15)
    })
  }
}

/**
 * Adds blur (focus lost) event listener to the specified node.
 * @param {HTMLElement} node - The node to attach the blur event listener to.
 * @param {Function} [onBlur=noop] - The callback function to be executed on blur.
 */
export function blurExit(node, onBlur = noop) {
  if (SUPPORTS.isAndroid) {
    if (!node.hasAttribute('tabindex')) node.tabIndex = 0
    node.role = 'button'
    node.addEventListener('blur', e => onBlur())
  }
}

/**
 * Adds hover event listener to the specified node.
 * @param {HTMLElement} node - The node to attach the click event listener to.
 * @param {Function} [hoverUpdate=noop] - The callback function to be executed on hover.
 */
export function hoverExit(node, hoverUpdate = noop) {
  if (!node.hasAttribute('tabindex')) node.tabIndex = 0
  node.role = 'button'
  node.addEventListener('pointerleave', e => {
    hoverUpdate()
  })
}

/**
 * Adds focus event listeners to the specified node.
 * @param {HTMLElement} node - The node to attach the event listeners to.
 * @param {Function} [focusUpdate=noop] - The callback function to be executed on focus.
 */
export function focus(node, focusUpdate = noop) {
  if (!node.hasAttribute('tabindex')) node.tabIndex = 0
  node.role = 'button'
  let focusTimeout
  let blurTimeout
  let active = false
  function clearTimeouts() {
    clearTimeout(focusTimeout)
    clearTimeout(blurTimeout)
  }
  function deactivate() {
    if (!active) return
    active = false
    clearTimeouts()
    focusUpdate(false)
    lastTapElement = null
    lastTapCurrent = null
    document.removeEventListener('pointerup', handleOutsideClick, true)
  }
  function handleOutsideClick(e) {
    const focused = e.target
    if (node && focused?.offsetParent != null && !node.contains(focused)) {
      deactivate()
    }
  }
  node.addEventListener('pointerleave', clearTimeouts)
  node.addEventListener('focus', () => {
    clearTimeouts()
    active = true
    document.addEventListener('pointerup', handleOutsideClick, true)
    focusTimeout = setTimeout(() => focusUpdate(true), 800)
    focusTimeout.unref?.()
  })
  node.addEventListener('focusout', () => {
    clearTimeouts()
    blurTimeout = setTimeout(() => {
      const focused = document.activeElement
      if (node && focused?.offsetParent != null && !node.contains(focused)) {
        deactivate()
      }
    })
    blurTimeout.unref?.()
  })
}

/**
 * Adds hover event listeners to the specified node.
 * @param {HTMLElement} node - The node to attach the event listeners to.
 * @param {Function} [hoverUpdate=noop] - The callback function to be executed on hover.
 */
export function hover(node, hoverUpdate = noop) {
  if (!node.hasAttribute('tabindex')) node.tabIndex = 0
  node.role = 'button'
  function handleHover(e) {
    if (e.pointerType !== 'touch' && lastPointerType !== 'touch' && lastHoverElement !== hoverUpdate) {
      if (!node.contains(e.target)) {
        lastHoverElement?.(false)
        lastTapElement?.(false)
      }
      if (lastTapElement !== hoverUpdate) hoverUpdate(true)
      lastHoverElement = hoverUpdate
      lastTapCurrent = e.currentTarget
    }
  }
  node.addEventListener('pointermove', handleHover)
  node.addEventListener('keydown', e => {
    if (e.key === 'Enter') {
      e.stopPropagation()
      lastTapElement?.(false)
      if (lastTapElement === hoverUpdate) {
        lastTapElement = null
      } else {
        hoverUpdate(true, true)
        lastTapElement = hoverUpdate
      }
    }
  })
  node.addEventListener('pointerleave', e => {
    if (e.pointerType === 'touch' || lastPointerType === 'touch') return
    if (lastHoverElement === hoverUpdate) {
      lastHoverElement = null
      if (!lastTapElement) lastTapCurrent = null
    }
    if (e.pointerType === 'mouse' || lastTapElement !== hoverUpdate) hoverUpdate(false)
  })
  node.addEventListener('pointerup', e => {
    if (e.pointerType === 'touch' && (!lastTapCurrent || !lastTapCurrent.contains(e.target))) {
      e.stopPropagation()
      lastHoverElement?.(false)
      lastTapElement?.(false)
      if (lastTapElement === hoverUpdate) {
        hoverUpdate(false, true)
        lastTapElement = null
        lastTapCurrent = null
      } else {
        hoverUpdate(true, true)
        lastTapElement = hoverUpdate
        lastTapCurrent = e.currentTarget
      }
    }
  })
}

/**
 * Calls back once the pointer stops or lingers on a node, so sweeping across it does nothing.
 * @param {HTMLElement} node
 * @param {() => void} onHover
 */
export function hoverIntent(node, onHover) {
  let stopTimeout
  let movingTimeout
  function cancel() {
    clearTimeout(stopTimeout)
    clearTimeout(movingTimeout)
    node.removeEventListener('pointermove', waitForStop, true)
  }
  function finish() {
    cancel()
    if (node.isConnected) onHover()
  }
  function waitForStop() {
    clearTimeout(stopTimeout)
    stopTimeout = setTimeout(finish, 50)
  }
  function start() {
    cancel()
    movingTimeout = setTimeout(finish, 400)
    node.addEventListener('pointermove', waitForStop, true)
    waitForStop()
  }
  return { start, cancel }
}

/**
 * Adds hover and click event listeners to the specified node.
 * @param {HTMLElement} node - The node to attach the event listeners to.
 * @param {Function} [cb=noop] - The callback function to be executed on click.
 * @param {Function} [onHover=noop] - The callback function to be executed on hover. Mouse and pen wait for `hoverIntent`.
 * @param {Function} [rcb=noop] - The callback function to be executed on right-click (alt click).
 */
export function hoverClick(node, [cb = noop, onHover = noop, rcb = noop, enterClick = false]) {
  const intent = hoverIntent(node, () => hoverUpdate(true))
  function hoverUpdate(state, tapped) {
    intent.cancel()
    onHover(state, tapped)
  }
  let pointerType = 'touch'
  let penClickPending = false
  if (!node.hasAttribute('tabindex')) node.tabIndex = 0
  node.role = 'button'
  function handleOutsideClick(e) {
    const focused = e.target
    if (node && focused?.offsetParent != null && !node.contains(focused)) {
      penClickPending = false
      hoverUpdate(false)
      lastTapElement = null
      lastHoverElement = null
      document.removeEventListener('pointerup', handleOutsideClick)
    }
  }
  function handleHover(e) {
    if (e.pointerType !== 'touch' && lastPointerType !== 'touch' && lastHoverElement !== hoverUpdate) {
      if (!node.contains(e.target)) {
        lastHoverElement?.(false)
        lastTapElement?.(false)
      }
      if (lastTapElement !== hoverUpdate) intent.start()
      document.addEventListener('pointerup', handleOutsideClick)
      lastHoverElement = hoverUpdate
      lastTapCurrent = e.currentTarget
      pointerType = e.pointerType
    }
  }
  node.addEventListener('pointermove', handleHover)
  node.addEventListener('pointerdown', e => {
    pointerType = e.pointerType
    penClickPending = e.pointerType === 'pen' && e.button === 0
  })
  node.addEventListener('click', () => (penClickPending = false), true)
  node.addEventListener('pointercancel', () => (penClickPending = false), true)
  node.addEventListener('click', e => {
    e.stopPropagation()
    if (pointerType !== 'touch' || lastTapElement === hoverUpdate || lastHoverElement === hoverUpdate) {
      cb(e)
      if (lastTapElement !== hoverUpdate) lastTapElement?.(false)
      lastTapElement = null
      if (lastHoverElement === hoverUpdate) lastHoverElement = null
      lastTapCurrent = null
      lastTapTarget = null
      if (pointerType === 'touch') navigator.vibrate(15)
      hoverUpdate(false)
      document.removeEventListener('pointerup', handleOutsideClick)
    } else {
      lastTapElement?.(false)
      hoverUpdate(true, true)
      document.addEventListener('pointerup', handleOutsideClick)
      lastTapElement = hoverUpdate
      lastTapTarget = e.target
      lastTapCurrent = e.currentTarget
    }
  })
  node.addEventListener('contextmenu', e => {
    penClickPending = false
    e.preventDefault()
    rcb(e)
  })
  node.addEventListener('keydown', e => {
    if (e.key === 'Enter') {
      e.stopPropagation()
      if (enterClick && e.target === node) {
        e.preventDefault()
        lastTapElement?.(false)
        lastTapElement = null
        if (lastHoverElement === hoverUpdate) lastHoverElement = null
        lastTapCurrent = null
        lastTapTarget = null
        hoverUpdate(false)
        document.removeEventListener('pointerup', handleOutsideClick)
        cb(e)
        return
      }
      lastTapElement?.(false)
      if (lastTapElement === hoverUpdate) {
        lastTapElement = null
        cb(e)
      } else {
        hoverUpdate(true, true)
        document.addEventListener('pointerup', handleOutsideClick)
        lastTapElement = hoverUpdate
      }
    }
  })
  node.addEventListener('pointerup', e => {
    if (e.pointerType !== 'touch') e.stopPropagation()
  })
  node.addEventListener('pointerleave', e => {
    if (e.pointerType === 'touch' || lastPointerType === 'touch') return
    // A pen release can leave hover range before its click is dispatched.
    if (penClickPending) return
    if (lastHoverElement === hoverUpdate) {
      lastHoverElement = null
      if (!lastTapElement) lastTapCurrent = null
    }
    if (e.pointerType === 'mouse' || lastTapElement !== hoverUpdate) {
      hoverUpdate(false)
      document.removeEventListener('pointerup', handleOutsideClick)
    }
  })
}

/**
 * Adds horizontal drag and swipe listeners to the specified node. Needs `touch-action: pan-y` on the node.
 * @param {HTMLElement} node - The node to attach the drag event listener to.
 * @param {Function} [dp=noop] - The callback function to be executed on drag.
 */
export function drag(node, dp = noop) {
  let activePointer = null
  let startX = 0
  let startY = 0
  let suppressClick = false
  node.role = 'presentation'
  // Listens on the document because a drag can end outside the node.
  function release(e) {
    if (e.pointerId !== activePointer) return
    activePointer = null
    document.removeEventListener('pointerup', release, true)
    document.removeEventListener('pointercancel', release, true)
    if (e.type === 'pointercancel') return
    const deltaX = e.clientX - startX
    const deltaY = e.clientY - startY
    if (Math.hypot(deltaX, deltaY) > 10) {
      suppressClick = true
      setTimeout(() => (suppressClick = false)).unref?.()
    }
    if (Math.abs(deltaX) > 50 && Math.abs(deltaX) > Math.abs(deltaY)) dp(deltaX)
  }
  node.addEventListener('pointerdown', e => {
    if (e.button !== 0 || !e.isPrimary || e.target.closest('.modal')) return
    activePointer = e.pointerId
    startX = e.clientX
    startY = e.clientY
    document.addEventListener('pointerup', release, true)
    document.addEventListener('pointercancel', release, true)
  })
  node.addEventListener('click', e => {
    if (!suppressClick) return
    e.preventDefault()
    e.stopPropagation()
  }, true)
}

/**
 * Handles smooth scrolling an element via drag scroll.
 * @param {HTMLElement} node - The node to attach the drag scroll event listener to.
 */
export function dragScroll(node) {
  let dragging = false
  let activePointer = null
  const threshold = 50
  let dragged = false
  let draggedX = 0
  let draggedY = 0
  let startX = 0
  let startY = 0
  let suppressClick = false
  const controller = new AbortController()
  const opts = { signal: controller.signal }
  node.addEventListener('pointerleave', () => {
    if (dragging && activePointer) {
      try { node.releasePointerCapture(activePointer) } catch {}
    }
    dragging = false
  }, opts)
  node.addEventListener('click', (e) => {
    if (suppressClick) {
      e.preventDefault()
      e.stopPropagation()
    }
    dragging = false
  }, opts)
  node.addEventListener('mouseleave', () => (dragging = false), opts)
  node.addEventListener('pointerdown', e => (activePointer = e.pointerId), opts)
  node.addEventListener('mouseup', () => {
    if (dragging && activePointer) {
      node.style.removeProperty('cursor')
      try { node.releasePointerCapture(activePointer) } catch {}
    }
    dragging = false
  }, opts)
  node.addEventListener('pointerup', (e) => {
    if (dragging && dragged) {
      suppressClick = true
      e.stopPropagation()
      setTimeout(() => (suppressClick = false)).unref?.()
    }
    if (dragging && activePointer) {
      node.style.removeProperty('cursor')
      try { node.releasePointerCapture(activePointer) } catch {}
    }
    dragging = false
  }, opts)
  node.addEventListener('mousedown', e => {
    const target = e.target
    if (target instanceof HTMLInputElement || target instanceof HTMLTextAreaElement || target.isContentEditable) return
    dragged = false
    dragging = true
    draggedX = 0
    draggedY = 0
    startX = e.clientX
    startY = e.clientY
  }, opts)
  node.addEventListener('mousemove', e => {
    if (!dragging) return true
    if (isMouseLeave(node, e.clientX, e.clientY)) {
      if (activePointer) try { node.releasePointerCapture(activePointer) } catch {}
      dragging = false
      return true
    }
    draggedX += Math.abs(e.clientX - startX)
    draggedY += Math.abs(e.clientY - startY)
    node.scrollBy(startX - e.clientX, startY - e.clientY)
    startX = e.clientX
    startY = e.clientY
    node.style.cursor = 'grabbing'
    if (draggedX > threshold || draggedY > threshold) {
      dragged = true
      try { node.setPointerCapture(activePointer) } catch {}
    }
  }, opts)
  function isMouseLeave(node, x, y) {
    const rect = node.getBoundingClientRect()
    return x < rect.left || x > rect.right || y < rect.top || y > rect.bottom
  }
  return { destroy: () => controller.abort() }
}

const Directions = { up: 1, right: 2, down: 3, left: 4 }
// const InverseDirections = { up: 'down', down: 'up', left: 'right', right: 'left' }
const DirectionKeyMap = { ArrowDown: 'down', ArrowUp: 'up', ArrowLeft: 'left', ArrowRight: 'right' }

/**
 * Calculates the direction between two points.
 * @param {Object} anchor - The anchor point.
 * @param {Object} relative - The relative point.
 * @returns {number} - The direction between the two points.
 */
function getDirection(anchor, relative) {
  return Math.round((Math.atan2(relative.y - anchor.y, relative.x - anchor.x) * 180 / Math.PI + 180) / 90) || 4
}

/**
 * Calculates the distance between two points.
 * @param {Object} anchor - The anchor point.
 * @param {Object} relative - The relative point.
 * @returns {number} - The distance between the two points.
 */
function getDistance(anchor, relative) {
  return Math.hypot(relative.x - anchor.x, relative.y - anchor.y)
}

/**
 * Gets keyboard-focusable elements within a specified element.
 * @param {Element} [element=document.body] - The element to search within.
 * @returns {Element[]} - An array of keyboard-focusable elements.
 */
function getKeyboardFocusableElements(element = document.body) {
  return [...element.querySelectorAll('a[href], button:not([disabled], [tabindex="-1"]), fieldset:not([disabled]), input:not([disabled]), optgroup:not([disabled]), option:not([disabled]), select:not([disabled]), textarea:not([disabled]), details, [tabindex]:not([tabindex="-1"], [disabled]), [contenteditable], [controls]')].filter(
    el => !el.getAttribute('aria-hidden')
  )
}

/**
 * Gets the position of an element.
 * @param {Element} element - The element to get the position of.
 * @returns {ElementPosition} - The position of the element.
 */
function getElementPosition(element) {
  const { x, y, width, height, top, left, bottom, right } = element.getBoundingClientRect()
  const inViewport = isInViewport({ top, left, bottom, right, width, height })
  return { element, x: x + width * 0.5, y: y + height * 0.5, inViewport }
}

/**
 * Gets the positions of all focusable elements.
 * @returns {ElementPosition[]} - An array of element positions.
 */
function getFocusableElementPositions() {
  const elements = []
  for (const element of getKeyboardFocusableElements(document.querySelector('.modal.show, .modal-soft.show') ?? document.body)) {
    const position = getElementPosition(element)
    if (position) elements.push(position)
  }
  return elements
}

/**
 * Checks if an element is within the viewport.
 * @param {Object} rect - The coordinates of the element.
 * @returns {boolean} - True if the element is within the viewport, false otherwise.
 */
function isInViewport({ top, left, bottom, right, width, height }) {
  return top + height >= 0 && left + width >= 0 && bottom - height <= window.innerHeight && right - width <= window.innerWidth
}

// function isVisible({ top, left, bottom, right }, element) {
//   for (const [x, y] of [[left, top], [right, top], [left, bottom], [right, bottom]]) {
//     if (document.elementFromPoint(x, y)?.isSameNode(element)) return true
//   }
//   return false
// }

/**
 * @param {ElementPosition[]} keyboardFocusable
 * @param {ElementPosition} currentElement
 * @param {string} direction
 * @returns {ElementPosition[]}
 */
function getElementsInDesiredDirection(keyboardFocusable, currentElement, direction) {
  // first try finding visible elements in desired direction
  return keyboardFocusable.filter(position => {
    // in order of computation cost
    if (position.element === currentElement.element) return false
    if (getDirection(currentElement, position) !== Directions[direction]) return false

    // filters out elements which are in the viewport, but are overlayed by other elements like a modal
    if (position.inViewport && !position.element.checkVisibility()) return false
    if (!position.inViewport && direction === 'right') return false // HACK: prevent right navigation from going to offscreen elements, but allow vertical elements!
    return true
  })
}

/**
 * Navigates using D-pad keys.
 * @param {string} [direction='up'] - The direction to navigate.
 */
function navigateDPad(direction = 'up') {
  const keyboardFocusable = getFocusableElementPositions()
  const currentElement = !document.activeElement || document.activeElement === document.body ? keyboardFocusable[0] : getElementPosition(document.activeElement)

  const elementsInDesiredDirection = getElementsInDesiredDirection(keyboardFocusable, currentElement, direction)

  // if there are elements in desired direction
  if (elementsInDesiredDirection.length) {
    const closestElement = elementsInDesiredDirection.reduce((reducer, position) => {
      const distance = getDistance(currentElement, position)
      if (distance < reducer.distance) return { distance, element: position.element }
      return reducer
    }, { distance: Infinity, element: null })

    /** @type {{element: HTMLElement}} */
    const { element } = closestElement

    const isInput = element.matches('input[type=text], input[type=url], input[type=number], textarea')
    // make readonly
    let wasReadOnly = false
    if (isInput) {
      wasReadOnly = element.readOnly
      element.readOnly = true
    }
    element.focus()
    if (isInput && !wasReadOnly) setTimeout(() => { element.readOnly = false })
    element.scrollIntoView({ block: 'center', inline: 'center', behavior: 'smooth' })
    // return
  }

  // no elements in desired direction, go to opposite end [wrap around] // this wasnt a good idea in the long run
  // const elementsInOppositeDirection = getElementsInDesiredDirection(keyboardFocusable, currentElement, InverseDirections[direction])
  // if (elementsInOppositeDirection.length) {
  //   const furthestElement = elementsInOppositeDirection.reduce((reducer, position) => {
  //     const distance = getDistance(currentElement, position)
  //     if (distance > reducer.distance) return { distance, element: position.element }
  //     return reducer
  //   }, { distance: -Infinity, element: null })

  //   furthestElement.element.focus()
  // }
}

// hacky, but make sure keybinds system loads first so it can prevent this from running
queueMicrotask(() => {
  document.addEventListener('keydown', e => {
    if (DirectionKeyMap[e.key]) {
      e.preventDefault()
      lastInteractionMethod = 'dpad'
      navigateDPad(DirectionKeyMap[e.key])
    } else lastInteractionMethod = 'keyboard'
  })
})
