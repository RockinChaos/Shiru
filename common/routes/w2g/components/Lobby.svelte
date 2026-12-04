<script>
  import { click } from '@/modules/lib/click.js'
  import User from '@/routes/w2g/components/User.svelte'
  import Message from '@/routes/w2g/components/Message.svelte'
  import { SendHorizontal, DoorOpen, UserPlus } from '@/modules/lib/icons.js'

  /** @type {{
   *   invite: any,
   *   lobbyState: import('simple-store-svelte').Writable<import('@/routes/w2g/components/w2g.js').W2GClient | null>
   * }} */
  let { invite, lobbyState = $bindable() } = $props()

  function cleanup () {
    lobbyState.value?.destroy()
    lobbyState.value = null
  }

  const peers = $derived($lobbyState?.peers)
  const messageStore = $derived($lobbyState?.messages)

  /**
   * @param {{ message: string, user: import('@/modules/providers/anilist/al.d.ts').Viewer | {id: string }, type: 'incoming' | 'outgoing', date: Date }[]} messages
   */
  function groupMessages (messages) {
    if (!messages?.length) return []
    const grouped = []
    for (const { message, user, type, date } of messages.slice(-50)) {
      const last = grouped[grouped.length - 1]
      if (last && last.user.id === user.id) {
        last.messages.push(message)
      } else {
        grouped.push({ user, messages: [message], type, date })
      }
    }
    return grouped
  }

  let message = $state('')
  let rows = $state(1)

  function sendMessage () {
    if (message.trim()) {
      lobbyState.value.message(message.trim())
      message = ''
      rows = 1
    }
  }

  function checkInput (e) {
    if (e.key === 'Enter' && e.shiftKey === false && message.trim()) {
      sendMessage()
      e.preventDefault()
    } else {
      rows = message.split('\n').length || 1
    }
  }
</script>

<div class='d-flex flex-column root w-full position-relative px-md-20 h-full overflow-hidden'>
  <div class='d-flex flex-md-row flex-column-reverse w-full h-full pt-20 pb-transition'>
    <div class='d-flex flex-column justify-content-end overflow-hidden flex-grow-1 px-20 pb-md-20'>
      {#each groupMessages($messageStore) as { user, messages, type, date }, groupIndex (groupIndex)}
        <Message time={date} {user} {messages} {type} />
      {/each}
      <div class='d-flex my-10'>
        <button class='btn text-danger d-flex mt-auto align-items-center justify-content-center mr-10 border-0 px-0 shadow-none' data-toggle='tooltip' aria-label='Leave' type='button' use:click={cleanup} style='height: 3.75rem !important; width: 3.75rem !important;'>
          <DoorOpen size='1.8rem' strokeWidth={2.5} />
        </button>
        <button class='btn text-success d-flex mt-auto align-items-center justify-content-center mr-20 border-0 px-0 shadow-none' data-toggle='tooltip' aria-label='Invite' type='button' use:click={invite} style='height: 3.75rem !important; width: 3.75rem !important;'>
          <UserPlus size='1.8rem' strokeWidth={2.5} />
        </button>
        <textarea
          bind:value={message}
          class='form-control h-auto mt-20 px-15 d-flex align-items-center justify-content-center line-height-normal w-auto flex-grow-1 long-input'
          {rows}
          style='resize: none; min-height: 0 !important'
          autocomplete='off'
          maxlength='2048'
          placeholder='Message' onkeydown={checkInput}></textarea>
        <button class='btn d-flex mt-auto align-items-center justify-content-center ml-20 border-0 px-0 shadow-none' data-toggle='tooltip' aria-label='Send' type='button' use:click={sendMessage} style='height: 3.75rem !important; width: 3.75rem !important;'>
          <SendHorizontal size='1.8rem' strokeWidth={2.5} />
        </button>
      </div>
    </div>
    <div class='d-flex flex-column w-350 max-w-full px-20'>
      {#if peers}
        <div class='font-size-20 font-weight-bold pl-5 pb-10'>
          {Object.values($peers).length} Member(s)
        </div>
        {#each Object.entries($peers) as [peerId, { user }] (peerId)}
          <User {user} />
        {/each}
      {/if}
    </div>
  </div>
</div>

<style>
  .pb-transition {
    transition: padding .4s ease;
    will-change: padding;
  }
</style>
