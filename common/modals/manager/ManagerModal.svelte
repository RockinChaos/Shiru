<script module>
  import { click } from '@/modules/lib/click.js'
  import { Search, X } from '@/modules/lib/icons.js'
  import { modal } from '@/modules/navigation.js'
  import SoftModal from '@/components/modals/SoftModal.svelte'
  import EditorModal from '@/modals/manager/EditorModal.svelte'
  import FileCard from '@/modals/manager/components/FileCard.svelte'
</script>
<script>
  import { matchKeys, matchPhrase } from '@/modules/util.js'
  import { cache } from '@/modules/cache.js'

  let { playFile, playing = $bindable(), files = $bindable() } = $props()

  let container = $state()
  let searchText = $state('')
  function filterResults(files, searchText) {
    if (!searchText?.length) return files
    return files.filter(({ name, media }) => matchPhrase(searchText, name, 0.4, false, true) || (media?.media?.id && matchKeys(cache.getMedia(media?.media?.id), searchText, ['title.userPreferred', 'title.english', 'title.romaji', 'title.native', 'synonyms'], 0.4))) || []
  }

  let editor = $state()
  window.addEventListener('fileEdit', (event) => {
    if (!event.detail?.manager) return
    modal.open(modal.FILE_MANAGER)
  })

  function close() {
    modal.close(modal.FILE_MANAGER)
  }
</script>

<SoftModal class='fluid-min-width mh-full d-flex flex-column rounded bg-very-dark pt-0 px-5 px-md-20 scrollbar-none' innerCss='pt-safe-area' showModal={$modal[modal.FILE_MANAGER]} {close} id={modal.FILE_MANAGER}>
  <div class='d-flex mt-10 mb-10'>
    <div class='mb-0 mr-5 ml-20'>
      <h3 class='mb-0 font-weight-bold text-white title font-size-24'>File Manager</h3>
      <h5 class='mb-0 mt-0 text-muted info font-size-12'>Something didn't resolve correctly? Please open an issue on GitHub so we can investigate and fix it!</h5>
    </div>
    <button type='button' class='btn btn-square ml-auto d-flex align-items-center justify-content-center rounded-2 flex-shrink-0 mt-10 mr-10' use:click={close}><X size='1.7rem' strokeWidth='3'/></button>
  </div>
  <FileCard {playFile} bind:file={playing} {files} playing={true} fileEdit={editor?.fileEdit} class='mr-30'/>
  <div class='input-group mt-10 long-input' class:d-none={files?.length < 2}>
    <Search size='2.6rem' strokeWidth='2.5' class='position-absolute z-10 text-dark-light h-full pl-10 ml-20 pointer-events-none' />
    <input
        type='search'
        class='form-control bg-dark-very-light pl-40 ml-20 mr-30 rounded-1 h-40 text-truncate'
        autocomplete='off'
        spellcheck='false'
        data-option='search'
        placeholder='Filter by file name or series title' bind:value={searchText} oninput={() => { container.scrollTo({ top: 0 }); }} />
  </div>
  <div bind:this={container} class='overflow-y-auto mt-10 pb-20'>
    {#each filterResults(files?.filter((file) => file !== playing), searchText) as file, index (index)}
      <FileCard {playFile} {file} {files} fileEdit={editor?.fileEdit} class={index === 0 ? `mt-15` : ``}/>
    {/each}
  </div>
</SoftModal>
<EditorModal bind:this={editor} />

<style>
  .long-input {
    position: relative;
  }
  .long-input::after {
    content: '';
    position: absolute;
    bottom: -2.2rem;
    left: 0;
    right: 0;
    height: 1.2rem;
    background: linear-gradient(to bottom, var(--dark-color-dim), transparent);
    pointer-events: none;
    z-index: 1;
  }
  .long-input.d-none::after {
    display: none;
  }
</style>
