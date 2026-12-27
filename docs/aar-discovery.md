# Optional AAR discovery

Open Search and expand **Discover anime with AAR**. Enter your own key from https://aarecords.tech/dashboard. Registration at https://aarecords.tech/signup includes a free API tier with daily quotas. Check https://aarecords.tech/pricing for current limits.

Use **Search by meaning** for a story, theme, or mood description. Use **Recommendations** with one to five titles or public IDs separated by commas, for example `Steins;Gate, al:1`. If a title is ambiguous, use an AniList or MyAnimeList ID. The **Similar** button uses a selected result as its recommendation seed.

Selecting a result opens Shiru's existing anime details flow using the returned AniList ID. It does not start playback or change your list. Entries without an AniList mapping are omitted.

AAR is an external service operated by the contributor. The plugin sends only the description or the explicit seeds you submit to https://api.aarecords.tech. It does not upload your watch history, AniList credentials, or library. The key stays in memory until you leave Search or use **Forget key**. See https://aarecords.tech/privacy.

Requests use the safe-for-work anime catalog and suppress the seed franchises for recommendations. Sequential requests wait 1.05 seconds after the previous response to respect the free tier. There are no automatic retries. Closing the panel or leaving Search cancels pending work.
