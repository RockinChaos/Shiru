<script>
  /** @type {{ genres?: string[], class?: string }} */
  const { genres, class: className = '' } = $props()
</script>

{#if genres?.length}
  <div class='card-caps text-truncate flex-shrink-0 {className}'>
    {#each genres as genre (genre)}
      <span>{genre}</span>
    {/each}
  </div>
{/if}

<style>
  span + span::before {
    content: '·';
    margin: 0 .5rem;
    color: hsla(var(--white-color-hsl), .35);
  }
</style>
