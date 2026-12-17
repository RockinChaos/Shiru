<div class='banner-sk pl-20 pb-20 justify-content-end d-flex flex-column h-full max-w-full banner'>
  {#each ['sk-title', 'sk-airing w-160 h-10', 'sk-genres w-180 h-10', 'sk-pills w-300 h-20', 'sk-line sk-first h-10', 'sk-line sk-desktop h-10 mt-11', 'sk-line sk-desktop h-10 mt-11', 'sk-line h-10 mt-11', 'sk-line h-10 mt-11', 'sk-actions', 'sk-progress'] as part, index (index)}
    <div class='{part} flex-shrink-0 skeleton-loader bg-skeleton rounded'></div>
  {/each}
</div>

<style>
  /* Sizes follow the text rows in FullBanner, so nothing shifts when it loads. */
  .banner-sk > div {
    max-width: calc(100% - 2rem);
  }
  .sk-title {
    width: 44rem;
    height: 2.8rem;
  }
  .sk-airing {
    margin-top: 1.47rem;
  }
  .sk-genres {
    margin-top: 1.79rem;
  }
  .sk-pills {
    margin-top: 1.48rem;
  }
  .sk-line {
    width: 72rem;
  }
  .sk-first {
    margin-top: 1.75rem;
  }
  .sk-actions {
    width: 32.8rem;
    height: 3.2rem;
    margin-top: 1.95rem;
  }
  .sk-progress {
    width: 24.6rem;
    height: .4rem;
    margin: 1.6rem 0 1rem;
  }
  @media (max-width: 576px) {
    .banner-sk {
      align-items: center;
      padding-right: 2rem;
      padding-bottom: .4rem !important;
    }
    .banner-sk > div {
      max-width: 100%;
    }
    .sk-desktop {
      display: none;
    }
    .sk-title {
      width: 40rem;
    }
    .sk-airing {
      margin-top: 1.66rem;
    }
    .sk-genres {
      margin-top: 1.92rem;
    }
    .sk-pills {
      margin-top: 1.55rem;
    }
    .sk-first {
      margin-top: 1.65rem;
    }
    .sk-actions {
      width: 36rem;
      height: 5rem;
    }
  }
</style>
