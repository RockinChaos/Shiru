<script>
  import { Check, X } from '@/modules/lib/icons.js'
  import { onDestroy } from 'svelte'
  import { click } from '@/modules/lib/click.js'

  /** @type {{
   *   click?: any,
   *   confirmClass?: string,
   *   confirmText?: string,
   *   confirmIcon?: any,
   *   cancelClass?: string,
   *   cancelText?: string,
   *   cancelIcon?: any,
   *   primaryClass?: string,
   *   actionClass?: string,
   *   timeout?: number,
   *   disabled?: boolean,
   *   dataToggle?: string,
   *   dataPlacement?: string,
   *   dataTitle?: string,
   *   title?: string,
   *   children?: import('svelte').Snippet
   * } & { [key: string]: any }} */
  const {
    click: _click = () => {},
    confirmClass = 'btn-primary',
    confirmText = 'Confirm',
    confirmIcon: ConfirmIcon = Check,
    cancelClass = '',
    cancelText = 'Cancel',
    cancelIcon: CancelIcon = X,
    primaryClass = '',
    actionClass = '',
    timeout = 5_000,
    disabled = false,
    dataToggle = '',
    dataPlacement = '',
    dataTitle = '',
    title = '',
    children,
    ...rest
  } = $props()

  let timeoutId = $state(null)
  let intervalId = null
  let countdownDuration = $state(1)
  let timeRemaining = $state(1)
  const progress = $derived((timeRemaining / countdownDuration) * 100)
  const reversed = $derived(actionClass.split(/\s+/).includes('flex-row-reverse'))

  const CLAZZ_TYPES = ['btn-primary', 'btn-secondary', 'btn-success', 'btn-danger', 'text-primary', 'text-secondary', 'text-success', 'text-danger', 'text-muted', 'text-white']
  /**
   * Removes button type classes from a base class list when the component already defines its own button type.
   *
   * @param {string} rest Class list (e.g. from rest.class).
   * @param {string} own Class list defined by the component itself.
   * @return {string} The sanitized class list with conflicting button types removed.
   */
  const sanitize = (rest = '', own = '') => {
    const ownHasBtnType = own.split(/\s+/).some(c => CLAZZ_TYPES.includes(c))
    return rest.split(/\s+/).filter(c => !ownHasBtnType || !CLAZZ_TYPES.includes(c)).join(' ')
  }

  /**
   * Starts the confirmation countdown or executes the action if confirmed.
   *
   * @param {boolean} [confirmed=false] Whether the action is confirmed.
   */
  function confirm(confirmed = false) {
    if (confirmed) {
      if (!disabled) _click()
      cleanup()
    } else {
      if (disabled) return
      const duration = timeout
      countdownDuration = duration || 1
      timeRemaining = countdownDuration
      intervalId = setInterval(() => (timeRemaining -= 100), 100)
      timeoutId = setTimeout(cleanup, duration)
    }
  }

  /** Clears timers and resets state. */
  function cleanup() {
    timeRemaining = countdownDuration
    clearTimeout(timeoutId)
    timeoutId = null
    clearInterval(intervalId)
    intervalId = null
  }

  /** Clears timers on component destroy. */
  onDestroy(cleanup)
</script>

<div class='d-contents'>
  <button type='button' class='{rest.class} {primaryClass} animate' class:hidden={timeoutId !== null} data-toggle={timeoutId === null && dataToggle || ''} data-placement={timeoutId === null && dataPlacement || ''} aria-label={title || undefined} data-title={timeoutId === null && dataTitle || undefined} {disabled} use:click={() => confirm()}>
    {@render children?.()}
  </button>
</div>
<div class='{actionClass} position-relative action-container d-contents animate' class:hidden={timeoutId === null}>
  <button type='button' class='{sanitize(rest.class, confirmClass)} {!confirmClass.includes(`w-auto`) ? `w-full` : ``} d-flex align-items-center justify-content-center position-relative overflow-hidden border-0 {confirmClass.replace(`w-auto`, ``)}' {disabled} use:click={() => confirm(true)}>
    {#if ConfirmIcon}
      <ConfirmIcon size='2rem' strokeWidth='3'/>
    {/if}
    <span class:ml-5={ConfirmIcon} class:d-none={!confirmText}>{confirmText}</span>
    <div class='position-absolute left-0 bottom-0 progress-bar' style='width: {reversed ? Math.max((progress - 50) * 2, 0) : Math.min(progress * 2, 100)}%'></div>
  </button>
  <button type='button' class='{sanitize(rest.class, cancelClass)} {!cancelClass.includes(`w-auto`) ? `w-full` : ``} d-flex align-items-center justify-content-center position-relative overflow-hidden border-0 {cancelClass.replace(`w-auto`, ``)}' {disabled} use:click={cleanup}>
    {#if CancelIcon}
      <CancelIcon size='2rem' strokeWidth='3'/>
    {/if}
    <span class:ml-5={CancelIcon} class:d-none={!cancelText}>{cancelText}</span>
    <div class='position-absolute left-0 bottom-0 progress-bar' style='width: {reversed ? Math.min(progress * 2, 100) : Math.max((progress - 50) * 2, 0)}%'></div>
  </button>
</div>

<style>
  .progress-bar {
    height: 2px;
    background: var(--warning-color);
    transition: width 0.1s linear;
  }
  .action-container {
    gap: 0.5rem;
  }
  .animate {
    transition: opacity 0.25s ease-out, transform 0.25s ease-out, filter 0.25s ease-out, scale 0.2s ease;
  }
  .animate.hidden {
    position: absolute;
    transform: translateX(-8px);
    pointer-events: none;
    filter: blur(4px);
    opacity: 0;
    height: 0;
    width: 0;
  }
</style>
