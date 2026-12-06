<script>
  import HomePage from '@/routes/home/HomePage.svelte'
  import PlayerPage from '@/routes/player/PlayerPage.svelte'
  import { nowPlaying as media, processed, processedFiles } from '@/modules/player/mediahandler.js'
  import SettingsPage from '@/routes/settings/SettingsPage.svelte'
  import WatchTogetherPage from '@/routes/w2g/WatchTogetherPage.svelte'
  import SchedulePage from '@/routes/SchedulePage.svelte'
  import TorrentPage from '@/routes/torrentManager/TorrentPage.svelte'
  import Miniplayer from '@/components/Miniplayer.svelte'
  import SearchPage from '@/routes/search/SearchPage.svelte'
  import { search, key } from '@/modules/sections.js'
  import { page, modal, playPage } from '@/modules/navigation.js'

  /** @type {{ statusTransition?: boolean }} */
  const { statusTransition = false } = $props()

  let playbackPaused = $state(true)
  let playbackReady = $state(false)
  let miniplayerShelved = $state(false)

  const visible = $derived(!$modal[modal.TORRENT_MENU] && !$modal[modal.NOTIFICATIONS] && !$modal[modal.PROFILE] && !$modal[modal.MINIMIZE_PROMPT] && !$modal[modal.TRAILER] && !$playPage && !$media?.display)
  const miniplayer = $derived(($media && (Object.keys($media).length > 0)) && (($page !== page.PLAYER && visible) || ($modal[modal.ANIME_DETAILS] && visible)))
</script>
<div class='w-full h-full position-absolute overflow-hidden' class:invisible={!($media && (Object.keys($media).length > 0)) || ($playPage && $modal[modal.ANIME_DETAILS]) || (!visible && ($page !== page.PLAYER))}>
  <Miniplayer active={miniplayer} {playbackPaused} {playbackReady} bind:shelved={miniplayerShelved} class='bg-dark-light rounded-10 {($page === page.PLAYER && !$modal[modal.ANIME_DETAILS]) ? `h-full` : ``}' >
    <PlayerPage files={$processed} playableFiles={$processedFiles} {miniplayer} bind:paused={playbackPaused} bind:ready={playbackReady} {miniplayerShelved} media={$media} />
  </Miniplayer>
</div>

{#if $page === page.SETTINGS}
  <SettingsPage {statusTransition}/>
{:else if $page === page.HOME}
  <HomePage />
{:else if $page === page.SEARCH}
  <SearchPage search={search} key={key}/>
{:else if $page === page.SCHEDULE}
  <SchedulePage />
{:else if $page === page.WATCH_TOGETHER}
  <WatchTogetherPage />
{:else if $page === page.TORRENT_MANAGER}
  <TorrentPage {statusTransition} />
{/if}