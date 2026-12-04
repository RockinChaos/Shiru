<script>
  import SmartImage from '@/components/visual/SmartImage.svelte'
  import { click } from '@/modules/lib/click.js'
  import { getAvatar } from '@/modules/util.js'
  import { COMMON } from '@/modules/bridge.js'
  import { ExternalLink } from '@/modules/lib/icons.js'

  /** @type {{
   *   user?: import('@/modules/providers/anilist/al.d.ts').Viewer | import('@/modules/providers/myanimelist/mal.d.ts').Viewer | {}
   * }} */
  const { user = {} } = $props()
</script>

<div class='d-flex align-items-center pb-10'>
  <SmartImage class='w-50 h-50 rounded-circle p-5 mt-auto' images={[user?.avatar?.medium, user?.picture, getAvatar(user?.id || 'Anonymous')]}/>
  <div class='font-size-18 line-height-normal pl-5'>
    {user?.name || 'Anonymous'}
  </div>
  {#if user?.name}
    <span class='cursor-pointer text-primary d-flex align-items-center ml-auto' data-toggle='tooltip' aria-label='View Profile' use:click={() => COMMON.openURI((user?.avatar?.medium ? 'https://anilist.co/user/' : 'https://myanimelist.net/profile/') + user.name)}>
      <ExternalLink size='2rem' />
    </span>
  {/if}
</div>
