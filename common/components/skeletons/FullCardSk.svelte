<div class='d-flex px-md-20 px-sm-10 px-5 py-10 position-relative content-visibility-auto justify-content-center'>
  <div class='card load-in m-0 p-0 full-card rounded d-flex flex-column'>
    <div class='full-banner skeleton-loader bg-skeleton position-relative flex-shrink-0'>
      <div class='banner-title position-absolute'>
        <div class='title-line rounded bg-dark'></div>
      </div>
    </div>
    <div class='d-flex flex-grow-1'>
      <div class='full-cover z-1 skeleton-loader bg-skeleton card-img flex-shrink-0'></div>
      <div class='full-body d-flex flex-column flex-grow-1 min-w-0'>
        <div class='divider-card d-flex gap-4 pb-8'>
          <div class='w-70 h-22 rounded bg-skeleton'></div>
          <div class='w-90 h-22 rounded bg-skeleton'></div>
          <div class='w-70 h-22 rounded bg-skeleton'></div>
        </div>
        <div class='genres h-11 mt-10 mb-4 rounded bg-skeleton'></div>
        <div class='h-11 mt-10 rounded bg-skeleton'></div>
        <div class='h-11 mt-10 rounded bg-skeleton'></div>
        <div class='short h-11 mt-10 rounded bg-skeleton'></div>
      </div>
    </div>
  </div>
</div>

<style>
  .banner-title {
    left: calc(var(--cover-width) + 3rem);
    right: 1.6rem;
    bottom: 1.2rem;
  }
  .title-line {
    width: 60%;
    height: 1.8rem;
  }
  .genres {
    width: 45%;
  }
  .short {
    width: 65%;
  }
</style>
