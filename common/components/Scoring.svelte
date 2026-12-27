<script>
  import { anilistClient } from '@/modules/providers/anilist/anilist.js'
  import { profiles, sync, getProfileKey, isAuthorized, alToken } from '@/modules/settings.js'
  import { getMediaMaxEp } from '@/modules/episodes.js'
  import { createListener, getFuzzyDate } from '@/modules/util.js'
  import { SUPPORTS } from '@/modules/support.js'
  import { click } from '@/modules/lib/click.js'
  import { writable } from 'simple-store-svelte'
  import { toast } from '@/modules/lib/toast.js'
  import { X, Bookmark, PencilLine } from '@/modules/lib/icons.js'
  import Helper from '@/modules/providers/helper.js'
  import Debug from 'debug'
  const debug = Debug('ui:scoring')

  // TODO: Needs redesign

  /** @type {{
   *   media: import('@/modules/providers/anilist/al.d.ts').Media,
   *   viewAnime?: boolean,
   *   previewAnime?: boolean
   * } & { [key: string]: any }} */
  const { media, viewAnime = false, previewAnime = false, ...rest } = $props()

  let scoringModal = $state()
  const showModal = writable(false)
  $effect(() => {
    if ($showModal) scoringModal?.focus()
  })

  let score = $state(0)
  let scoreFormat = $state(Helper.getScoreFormat())
  const maxScore = $derived(scoreFormat === 'POINT_100' ? 100 : 10)
  const userScore = $derived(maxScore === 100 ? Math.round(score * 10) : score)
  let status = $state('NOT IN LIST')
  let episode = $state(0)
  let totalEpisodes = $state('?')

  const scoreName = {
    10: '(Masterpiece)',
    9: '(Great)',
    8: '(Very Good)',
    7: '(Good)',
    6: '(Fine)',
    5: '(Average)',
    4: '(Bad)',
    3: '(Very bad)',
    2: '(Horrible)',
    1: '(Appalling)',
    0: 'Not Rated'
  }

  async function toggleModal (state) {
    if (state.save || state.delete) {
      showModal.set(false)
      if (state.save) {
        await saveEntry()
      } else if (state.delete) {
        await deleteEntry()
      }
    } else {
      const open = !$showModal
      if (open && !media.mediaListEntry) {
        const { id } = media
        await Helper.getClient().userLists.value?.catch(() => {})
        if (media?.id !== id) return
      }
      scoreFormat = Helper.getScoreFormat()
      score = (media.mediaListEntry?.score ? media.mediaListEntry?.score : 0)
      status = (media.mediaListEntry?.status ? media.mediaListEntry?.status : 'NOT IN LIST')
      episode = (media.mediaListEntry?.progress ? media.mediaListEntry?.progress : 0)
      totalEpisodes = (getMediaMaxEp(media) ? `${getMediaMaxEp(media)}` : '?')
      showModal.set(open)
    }
  }

  async function deleteEntry() {
    score = 0
    episode = 0
    status = 'NOT IN LIST'
    if (media.mediaListEntry) {
      const res = await Helper.delete(media, alToken ? {id: media.mediaListEntry.id, idAni: media.id} : {idMal: media.idMal})
      const description = `${anilistClient.title(media)} has been deleted from your list.`
      printToast(res, description, false, false)
      if (sync.value.length > 0) { // handle profile syncing
        for (const profile of profiles.value) {
          if (sync.value.includes(getProfileKey(profile))) {
            const anilist = profile.viewer?.data?.Viewer?.avatar
            const listId = (anilist ? { id: (await anilistClient.profileListEntry(media.id, profile))?.id } : { idMal: media.idMal })
            if (listId?.id || listId?.idMal) {
              const res = await Helper.delete(media, {...listId, token: profile.token, refresh_in: profile.refresh_in, anilist})
              printToast(res, description, false, profile)
            }
          }
        }
      }
    }
  }

  async function saveEntry() {
    if (!status.includes('NOT IN LIST')) {
      const fuzzyDate = getFuzzyDate(media, status)
      const variables = {
              id: media.id,
              idMal: media.idMal,
              status,
              episode,
              score: alToken ? (score * 10) : score, // AniList score scale is out of 100, others use a scale of 10.
              repeat: media.mediaListEntry?.repeat || 0,
              lists: media.mediaListEntry?.customLists?.filter(list => list.enabled).map(list => list.name) || [],
              ...fuzzyDate
            }
      if (media?.mediaListEntry?.status !== variables.status || media?.mediaListEntry?.progress !== variables.episode || media?.mediaListEntry?.score !== variables.score || media?.mediaListEntry?.repeat !== variables.repeat) {
        const res = await Helper.entry(media, variables)
        const description = `Title: ${anilistClient.title(media)}\nStatus: ${Helper.statusName[status]}\nEpisode: ${episode} / ${totalEpisodes}${score !== 0 ? `\nYour Score: ${userScore}` : ''}`
        printToast(res, description, true, false)
        if (sync.value.length > 0) { // handle profile syncing
          for (const profile of profiles.value) {
            if (sync.value.includes(getProfileKey(profile))) {
              const anilist = profile.viewer?.data?.Viewer?.avatar
              const res = await Helper.entry(media, {
                ...variables,
                lists: undefined,
                score: (anilist ? (score * 10) : score),
                token: profile.token,
                refresh_in: profile.refresh_in,
                anilist
              })
              printToast(res, description, true, profile)
            }
          }
        }
      } else {
        toast.warning('No Changes to List', {
          description: `Title: ${anilistClient.title(media)}\nStatus: ${Helper.statusName[status]}\nEpisode: ${episode} / ${totalEpisodes}${score !== 0 ? `\nYour Score: ${userScore}` : ''}`,
          respectLevel: true,
          duration: 6000
        })
      }
    } else {
       await deleteEntry()
    }
  }

  function printToast(res, description, save, profile) {
    const who = (profile ? ' for ' + profile.viewer.data.Viewer.name + (profile.viewer?.data?.Viewer?.avatar ? ' (AniList)' : ' (MyAnimeList)')  : '')
    if ((save && res?.data?.SaveMediaListEntry) || (!save && !res.errors)) {
      debug(`List Updated${who}: ${description.replace(/\n/g, ', ')}`)
      if (!profile) {
        if (save) {
          toast.success('List Updated', {
            description,
            respectLevel: true,
            duration: 6000
          })
        } else {
          toast.warning('List Updated', {
            description,
            respectLevel: true,
            duration: 9000
          })
        }
      }
    } else {
      const error = `\n${Helper.getErrorReason(res)}`
      debug(`Error: Failed to ${(save ? 'update' : 'delete title from')} user list${who} with: ${description.replace(/\n/g, ', ')} ${error}`)
      toast.error('Failed to ' + (save ? 'Update' : 'Delete') + ' List' + who, {
        description: description + error,
        respectLevel: true,
        duration: 9000
      })
    }
  }

  /**
   * @param {Event & { currentTarget: HTMLInputElement }} event
   */
  function handleEpisodes(event) {
    const enteredValue = event.currentTarget.value
    if (/^\d+$/.test(enteredValue)) {
      const maxEpisodes = getMediaMaxEp(media) || (media.status === 'RELEASING' ? 12 : 0)
      if (parseInt(enteredValue) > maxEpisodes) {
        episode = maxEpisodes
        event.currentTarget.value = episode
      } else {
        episode = parseInt(enteredValue)
        event.currentTarget.value = episode
      }
    } else {
      episode = 0
    }
  }

  $effect(() => {
    if ($showModal) {
      const { reactive, init } = createListener([`scoring`, `scoring-btn`])
      init(true, true)
      const unsubscribe = reactive.subscribe(value => {
        if (!value) {
          unsubscribe()
          showModal.set(false)
          init(false, true)
        }
      })
    }
  })
</script>

<div class='score-dropdown {viewAnime ? `z-10` : `z-1`} {rest.class}' class:ml-10={!rest.class}>
  <button type='button' id='list-btn' data-toggle='tooltip' data-placement='top' data-title='List Editor' class='btn scoring-btn font-size-{viewAnime ? `20 btn-lg` : `16`} btn-square shadow-none border-0 d-flex align-items-center justify-content-center' class:bg-dark-light={!previewAnime} use:click={() => toggleModal({ toggle: !$showModal })} disabled={!isAuthorized()}>
    {#if media?.mediaListEntry}
      <PencilLine size='1.7rem' />
    {:else}
      <Bookmark size='1.7rem' />
    {/if}
  </button>
  {#if isAuthorized()}
    <div bind:this={scoringModal} class='modal scoring position-absolute bg-dark-dim shadow-lg rounded-3 p-20 z-30 {$showModal ? `visible` : `invisible`} {!previewAnime && !viewAnime ? `banner ${SUPPORTS.isAndroid ? `ml--255` : ``}` : !previewAnime ? `viewAnime` : `previewAnime`} {(!previewAnime || !viewAnime) ? `w-auto h-auto` : ``}' use:click={() => {}}>
      <div class='d-flex justify-content-between align-items-center'>
        <h5 class='font-weight-bold'>List Editor</h5>
        <button type='button' class='btn btn-square d-flex align-items-center justify-content-center' data-toggle='tooltip' aria-label='Close' use:click={() => toggleModal({ toggle: false })}><X size='1.7rem' strokeWidth='3'/></button>
      </div>
      <div class='modal-body'>
        <div class='form-group mb-15'>
          <label class='d-block mb-5' for='status'>Status</label>
          <select class='form-control bg-dark-light' class:noList={status?.includes('NOT IN LIST')} id='status' required bind:value={status}>
            <option value='NOT IN LIST' selected disabled hidden>Not on List</option>
            <option value='CURRENT'>Watching</option>
            <option value='PLANNING'>Planning</option>
            <option value='COMPLETED'>Completed</option>
            <option value='PAUSED'>Paused</option>
            <option value='DROPPED'>Dropped</option>
            <option value='REPEATING'>Rewatching</option>
          </select>
        </div>
        <div class='form-group'>
          <label class='d-block mb-5' for='episode'>Episode</label>
          <div class='d-flex'>
            <input class='form-control bg-dark-light w-full' type='number' id='episode' bind:value={episode} oninput={handleEpisodes} />
            <div>
              <span class='total-episodes position-absolute text-right pointer-events-none'>/ {totalEpisodes}</span>
            </div>
          </div>
        </div>
        <div class='form-group'>
          <label class='d-block mb-5' for='score'>Your Score</label>
          {#key scoreFormat}
            <input class='w-full bg-dark-light' type='range' id='score' min='0' max='10' step={['POINT_100', 'POINT_10_DECIMAL'].includes(scoreFormat) ? 0.1 : 1} bind:value={score} />
          {/key}
          <div class='d-flex justify-content-center'>
            {#if score !== 0}
              <span class='text-center text-decoration-underline font-weight-bold'>{userScore}</span>
              <span class='ml-5'>/ {maxScore}</span>
            {/if}
            <span class='ml-5'>{scoreName[Math.floor(score) || Math.ceil(score)]}</span>
          </div>
        </div>
      </div>
      <div class='d-flex justify-content-center'>
        {#if !status.includes('NOT IN LIST') && media?.mediaListEntry}
          <button type='button' class='btn btn-delete btn-secondary text-dark mr-20 font-weight-bold shadow-none d-flex align-items-center justify-content-center' use:click={() => toggleModal({ delete: true })}><span>Delete</span></button>
        {/if}
        <button type='button' class='btn btn-save btn-secondary text-dark font-weight-bold shadow-none d-flex align-items-center justify-content-center' use:click={() => toggleModal({ save: true })}><span>Save</span></button>
      </div>
    </div>
  {/if}
</div>

<style>
  .modal:global(.absolute-container) {
    left: -48% !important;
  }
  @media (hover: hover) and (pointer: fine) {
    .btn-delete:hover {
      color: white !important;
      background: darkred !important;
    }
    .btn-save:hover {
      color: white !important;
      background: darkgreen !important;
    }
  }
  .total-episodes {
    margin-top: 0.65rem;
    right: 4rem;
  }
  .previewAnime {
    top: .8rem;
    left: .5rem;
    width: min(20rem, calc(100% - 10.2rem)) !important;
    max-height: calc(100% - 1.6rem);
    padding: 1rem 1.5rem !important;
    cursor: auto;
  }
  .previewAnime .form-group {
    margin-bottom: 1rem !important;
  }
  .previewAnime .btn-delete {
    margin-right: 1rem !important;
  }
  .viewAnime {
    top: auto;
    left: auto;
    margin-top: -20rem;
    margin-left: 5rem;
  }
  .banner {
    top: 0;
    left: auto;
    margin-top: 1rem;
    margin-left: -23.7rem;
  }
  .ml--255 {
    margin-left: -25.5rem !important;
  }
  .visible {
    animation: 0.15s ease 0s 1 load-in;
    will-change: transform, opacity;
  }
  .invisible {
    animation: load-out 0.15s ease-out forwards;
    will-change: transform, opacity;
  }
  .noList {
    color: var(--placeholder-color) !important;
  }
  @keyframes load-in {
    from {
      opacity: 0;
      transform: scale(0.95);
    }
    to {
      opacity: 1;
      transform: scale(1);
    }
  }
  @keyframes load-out {
    from {
      opacity: 1;
      transform: scale(1);
    }
    to {
      opacity: 0;
      transform: scale(0.95);
    }
  }
</style>
