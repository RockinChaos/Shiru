<script>
  import { modal } from '@/modules/navigation.js'

  /** @type {{
   *   id: any,
   *   showModal: any,
   *   shouldRender?: boolean,
   *   close: any,
   *   css?: string,
   *   innerCss?: string,
   *   children?: import('svelte').Snippet
   * } & { [key: string]: any }} */
  const {
    id,
    showModal,
    shouldRender = false,
    close,
    css = '',
    innerCss = '',
    children,
    ...rest
  } = $props()

  let pressedBackdrop = false

  function handleKeydown(event) {
    if (!showModal || event.key !== 'Escape' || !modal.focused || modal.focused !== id) return
    const target = event.target
    if (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable) {
      target.blur()
      event.preventDefault()
    } else close()
  }
</script>

<svelte:window onkeydown={handleKeydown} />

<div class='modal-soft position-absolute d-flex align-items-center justify-content-center z-50 w-full h-full {css}' class:hide={!showModal} class:show={showModal} id={`${id}_modal`}>
  <div class='modal-soft-dialog d-flex align-items-center justify-content-center pt-spacious-40 {innerCss}' tabindex='-1' role='button' class:hide={!showModal} class:show={showModal} onpointerdown={event => {
    pressedBackdrop = event.target === event.currentTarget
  }} onpointerup={event => {
    const shouldClose = pressedBackdrop && event.target === event.currentTarget
    pressedBackdrop = false
    if (shouldClose) close(event)
  }} onpointercancel={() => {
    pressedBackdrop = false
  }}>
    <div class='overflow-hidden d-flex flex-column overflow-y-scroll {rest.class}'>
      {#if showModal || shouldRender}
        {@render children?.()}
      {/if}
    </div>
  </div>
</div>

<style>
  .modal-soft {
    background-color: hsla(var(--black-color-hsl), 0.85);
    transition: opacity .2s ease-in-out, visibility .2s ease-in-out;
  }
  .modal-soft.show {
    visibility: visible;
    opacity: 1;
  }
  .modal-soft.hide {
    visibility: hidden;
    opacity: 0;
  }
  .modal-soft-dialog {
    width: 100%;
    height: 100%;
    transition: transform .2s ease-in-out;
    transform-origin: bottom center;
  }
  .modal-soft-dialog.show {
    transform: scale(1);
  }
  .modal-soft-dialog.hide {
    transform: scale(0.95);
  }
  .modal-soft-dialog:focus-visible {
    box-shadow: unset !important;
  }
</style>