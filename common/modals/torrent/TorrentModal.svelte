<script>
  import SoftModal from '@/components/modals/SoftModal.svelte'
  import TorrentResults from '@/modals/torrent/components/TorrentResults.svelte'
  import { modal } from '@/modules/navigation.js'

  function close () {
    modal.close(modal.TORRENT_MENU)
  }
</script>

<SoftModal class='m-0 w-full wm-1150 h-full rounded bg-very-dark pt-0 mx-sm-20 scrollbar-none' bind:showModal={$modal[modal.TORRENT_MENU]} {close} id={modal.TORRENT_MENU}>
  <TorrentResults search={modal.value[modal.TORRENT_MENU].data} {close} />
</SoftModal>