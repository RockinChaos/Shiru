import { DOMPARSER, countdown, sanitiseObject } from '@/modules/util.js'
import { anilistClient } from '@/modules/providers/anilist/anilist.js'
import { toast } from '@/modules/lib/toast.js'
import SectionsManager, { search, key } from '@/modules/sections.js'
import { page, modal } from '@/modules/navigation.js'
import clipboard from '@/modules/lib/clipboard.js'
import { airingSchedule } from '@/modules/anime/airingschedule.js'
import { getEpisodeMetadataForMedia, nextAiring } from '@/modules/episodes.js'
import { settings } from '@/modules/settings.js'
import { ELECTRON } from '@/modules/bridge.js'
import { derived } from 'simple-store-svelte'
import { Drama, BookHeart, MountainSnow, Laugh, Droplets, FlaskConical, Ghost, Skull, HeartPulse, Volleyball, Car, Brain, Footprints, Guitar, Bot, Sparkles, WandSparkles, Activity, Adult } from '@/modules/lib/icons.js'

const imageRx = /\.(jpeg|jpg|gif|png|webp)/i

clipboard.addEventListener('files', ({ detail }) => {
  for (const file of detail) {
    if (file.type.startsWith('image')) {
      toast.promise(traceAnime(file), {
        description: 'You can also paste an URL to an image.',
        loading: 'Looking up anime for image...',
        success: 'Found anime for image!',
        error: 'Couldn\'t find anime for specified image! Try to remove black bars, or use a more detailed image.'
      })
    }
  }
})

clipboard.addEventListener('text', ({ detail }) => {
  for (const { type, text } of detail) {
    let src = null
    if (type === 'text/html') {
      src = DOMPARSER(text, 'text/html').querySelectorAll('img')[0]?.src
    } else if (imageRx.exec(text)) {
      src = text
    }
    if (src) {
      toast.promise(traceAnime(src), {
        description: 'You can also paste an URL to an image.',
        loading: 'Looking up anime for image...',
        success: 'Found anime for image!',
        error: 'Couldn\'t find anime for specified image! Try to remove black bars, or use a more detailed image.'
      })
    }
  }
})

export async function handleAnime (detail) {
  const foundMedia = await anilistClient.requestMedia(detail.id, detail.isMal)
  if (foundMedia) {
    ELECTRON.showAndFocus()
    modal.open(modal.ANIME_DETAILS, foundMedia)
  }
}

export async function traceAnime (image) { // WAIT lookup logic
  let options
  let url = `https://api.trace.moe/search?cutBorders&url=${image}`
  if (image instanceof Blob) {
    options = {
      method: 'POST',
      body: image,
      headers: { 'Content-type': image.type }
    }
    url = 'https://api.trace.moe/search'
  }
  const res = await fetch(url, options)
  const { result } = await res.json()

  if (result?.length) {
    const ids = result.map(({ anilist }) => anilist).filter(Boolean)
    search.value = {
      clearNow: true,
      clearNext: true,
      load: (page = 1, perPage = 50, variables = {}) => {
        const res = anilistClient.searchIDS({ page, perPage, id: ids, ...sanitiseObject(variables) }).then(async res => {
          for (const [index, media] of (res.data?.Page?.media || []).entries()) {
            const counterpart = result.find(({ anilist }) => anilist === media.id)
            const metadata = (await getEpisodeMetadataForMedia(media))?.[counterpart.episode] || {}
            res.data.Page.media[index] = {
              media,
              episode: counterpart.episode,
              similarity: counterpart.similarity,
              episodeData: {
                ...metadata,
                ...(counterpart.image && { image: counterpart.image }),
                ...(counterpart.video && { video: counterpart.video })
              }
            }
          }
          res.data?.Page?.media?.sort((a, b) => b.similarity - a.similarity)
          return res
        })
        return SectionsManager.wrapResponse(res, result.length, 'episode')
      }
    }
    key.value = {}
    page.navigateTo(page.SEARCH)
  } else {
    throw new Error('Search Failed \n Couldn\'t find anime for specified image! Try to remove black bars, or use a more detailed image.')
  }
}

export const durationMap = { // guesstimate durations based off format type.
  TV: 25,
  TV_SHORT: 5,
  MOVIE: 90,
  SPECIAL: 45,
  OVA: 25,
  ONA: 25,
  MUSIC: 5,
  undefined: 5,
  null: 5,
}

export const formatMap = {
  TV: 'TV Series',
  TV_SHORT: 'TV Short',
  MOVIE: 'Movie',
  SPECIAL: 'Special',
  OVA: 'OVA',
  ONA: 'ONA',
  MUSIC: 'Music',
  undefined: 'N/A',
  null: 'N/A'
}

export const statusColorMap = {
  CURRENT: 'var(--current-color)',
  PLANNING: 'var(--planning-color)',
  COMPLETED: 'var(--completed-color)',
  PAUSED: 'var(--paused-color)',
  REPEATING: 'var(--repeating-color)',
  DROPPED: 'var(--dropped-color)'
}

export const genreIcons = {
  'Action': Activity,
  'Adventure': MountainSnow,
  'Comedy': Laugh,
  'Drama': Drama,
  'Ecchi': Droplets,
  'Fantasy': WandSparkles,
  'Hentai': Adult,
  'Horror': Skull,
  'Mahou Shoujo': Sparkles,
  'Mecha': Bot,
  'Music': Guitar,
  'Mystery': Footprints,
  'Psychological': Brain,
  'Romance': BookHeart,
  'Sci-Fi': FlaskConical,
  'Slice of Life': Car,
  'Sports': Volleyball,
  'Supernatural': Ghost,
  'Thriller': HeartPulse
}

export const genreList = derived(settings, $settings => [
  'Action',
  'Adventure',
  'Comedy',
  'Drama',
  'Ecchi',
  'Fantasy',
  ...($settings.adult === 'hentai' ? ['Hentai'] : []),
  'Horror',
  'Mahou Shoujo',
  'Mecha',
  'Music',
  'Mystery',
  'Psychological',
  'Romance',
  'Sci-Fi',
  'Slice of Life',
  'Sports',
  'Supernatural',
  'Thriller'
])

export const tagList = derived(settings, $settings => [
  'Chuunibyou',
  'Demons',
  'Food',
  'Heterosexual',
  'Isekai',
  'Iyashikei',
  'Josei',
  'Magic',
  'Yuri',
  'Love Triangle',
  'Female Harem',
  'Male Harem',
  'Mixed Gender Harem',
  'Arranged Marriage',
  'Marriage',
  'Martial Arts',
  'Military',
  'Nudity',
  'Parody',
  'Reincarnation',
  'Satire',
  'School',
  'Seinen',
  'Shogi',
  'Shoujo',
  'Shounen',
  'Slavery',
  'Space',
  'Super Power',
  'Superhero',
  'Teens\' Love',
  'Unrequited Love',
  'Vampire',
  'Kids',
  'Gekiga',
  'Gender Bending',
  'Body Swapping',
  'Boys\' Love',
  'Brainwashing',
  'Cute Boys Doing Cute Things',
  'Cute Girls Doing Cute Things',
  '4-koma',
  'Achromatic',
  'Achronological Order',
  'Acrobatics',
  'Acting',
  'Adoption',
  'Advertisement',
  'Afterlife',
  'Age Gap',
  'Age Regression',
  'Agriculture',
  'Agender',
  'Airsoft',
  'Alchemy',
  'Aliens',
  'Alternate Universe',
  'American Football',
  'Amnesia',
  'Amputation',
  'Ancient China',
  'Animals',
  'Angels',
  'Anthropomorphism',
  'Anthology',
  'Anti-Hero',
  'Anachronism',
  'Archery',
  'Artificial Intelligence',
  'Aromantic',
  'Assassins',
  'Astronomy',
  'Asexual',
  'Athletics',
  'Augmented Reality',
  'Autobiographical',
  'Aviation',
  'Badminton',
  'Ballet',
  'Band',
  'Bar',
  'Baseball',
  'Basketball',
  'Battle Royale',
  'Biographical',
  'Bisexual',
  'Blackmail',
  'Board Game',
  'Boarding School',
  'Body Horror',
  'Body Image',
  'Bowling',
  'Boxing',
  'Bullying',
  'Butler',
  'Calligraphy',
  'Camping',
  'Card Battle',
  'Cars',
  'Cannibalism',
  'Chibi',
  'Cosmic Horror',
  'Creature Taming',
  'Crossover',
  'CGI',
  'Centaur',
  'Cheerleading',
  'Chimera',
  'Circus',
  'Coastal',
  'Class Struggle',
  'Classic Literature',
  'Classical Music',
  'Clone',
  'Cohabitation',
  'College',
  'Coming of Age',
  'Conspiracy',
  'Cosplay',
  'Cowboys',
  'Crime',
  'Criminal Organization',
  'Crossdressing',
  'Cult',
  'Cultivation',
  'Curses',
  'Cyberpunk',
  'Cyborg',
  'Cycling',
  'Dancing',
  'Death Game',
  'Delinquents',
  'Denpa',
  'Desert',
  'Detective',
  'Disability',
  'Dissociative Identities',
  'Dinosaurs',
  'Drawing',
  'Dragons',
  'Drugs',
  'Dullahan',
  'Dungeon',
  'Dystopian',
  'E-Sports',
  'Eco-Horror',
  'Economics',
  'Educational',
  'Elderly Protagonist',
  'Elf',
  'Ensemble Cast',
  'Environmental',
  'Episodic',
  'Ero Guro',
  'Estranged Family',
  'Espionage',
  'Exhibitionism',
  'Exorcism',
  'Fairy',
  'Fairy Tale',
  'Fake Relationship',
  'Family Life',
  'Fashion',
  'Femboy',
  'Female Protagonist',
  'Fencing',
  'Filmmaking',
  'Firefighters',
  'Fishing',
  'Fitness',
  'Flash',
  'Football',
  'Foreign',
  'Found Family',
  'Full CGI',
  'Full Color',
  'Fugitive',
  'Gambling',
  'Gangs',
  'Ghost',
  'Go',
  'Gods',
  'Goblin',
  'Golf',
  'Gore',
  'Guns',
  'Gyaru',
  'Graduation Project',
  'Handball',
  'Henshin',
  'Hikikomori',
  'Hip-hop Music',
  'Historical',
  'Homeless',
  'Horticulture',
  'Human Experimentation',
  'Human Pet',
  'Ice Skating',
  'Idol',
  'Incest',
  'Indigenous Cultures',
  'Inn',
  'Interspecies',
  'Jazz Music',
  'Judo',
  'Kabuki',
  'Kaiju',
  'Karuta',
  'Kemonomimi',
  'Kingdom Management',
  'Konbini',
  'Kuudere',
  'Language Barrier',
  'Lacrosse',
  'LGBTQ+ Themes',
  'Long Strip',
  'Lost Civilization',
  'Maids',
  'Makeup',
  'Male Protagonist',
  'Mafia',
  'Mahjong',
  'Manzai',
  'Matriarchy',
  'Matchmaking',
  'Medicine',
  'Medieval',
  'Memory Manipulation',
  'Mermaid',
  'Meta',
  'Metal Music',
  'Mixed Media',
  'Modeling',
  'Mopeds',
  'Monster Boy',
  'Monster Girl',
  'Motorcycles',
  'Mountaineering',
  'Musical Theater',
  'Mythology',
  'Natural Disaster',
  'Necromancy',
  'Nekomimi',
  'Ninja',
  'No Dialogue',
  'Noir',
  'Non-fiction',
  'Nun',
  'Office',
  'Office Lady',
  'Oiran',
  'Ojou-sama',
  'Omegaverse',
  'Orphan',
  'Otaku Culture',
  'Outdoor Activities',
  'Pandemic',
  'Parkour',
  'Parenthood',
  'Photography',
  'Pirates',
  'Philosophy',
  'Poker',
  'Police',
  'Politics',
  'Polyamorous',
  'POV',
  'Post-Apocalyptic',
  'Primarily Adult Cast',
  'Primarily Animal Cast',
  'Primarily Child Cast',
  'Primarily Female Cast',
  'Primarily Male Cast',
  'Primarily Teen Cast',
  'Pregnancy',
  'Prison',
  'Prophecy',
  'Proxy Battle',
  'Psychosexual',
  'Puppetry',
  'Rakugo',
  'Rape',
  'Real Robot',
  'Rehabilitation',
  'Religion',
  'Rescue',
  'Restaurant',
  'Revenge',
  'Reverse Isekai',
  'Robots',
  'Rock Music',
  'Rotoscoping',
  'Royal Affairs',
  'Rural',
  'Rugby',
  'Sadism',
  'Samurai',
  'School Club',
  'Scuba Diving',
  'Shapeshifting',
  'Ships',
  'Short-Form Chapter',
  'Shrine Maiden',
  'Skateboarding',
  'Skeleton',
  'Slapstick',
  'Software Development',
  'Snowscape',
  'Space Opera',
  'Spearplay',
  'Stop Motion',
  'Steampunk',
  'Succubus',
  'Suicide',
  'Sumo',
  'Surfing',
  'Super Robot',
  'Surreal Comedy',
  'Survival',
  'Swordplay',
  'Swimming',
  'Table Tennis',
  'Tanks',
  'Tanned Skin',
  'Teacher',
  'Tennis',
  'Terrorism',
  'Time Loop',
  'Time Manipulation',
  'Time Skip',
  'Tokusatsu',
  'Tomboy',
  'Torture',
  'Tragedy',
  'Trains',
  'Transgender',
  'Travel',
  'Triads',
  'Tsundere',
  'Twins',
  'Urban',
  'Urban Fantasy',
  'Veterinarian',
  'Video Games',
  'Vikings',
  'Villainess',
  'Virtual World',
  'Vocal Synth',
  'Volleyball',
  'VTuber',
  'War',
  'Watersports',
  'Werewolf',
  'Witch',
  'Wilderness',
  'Work',
  'Wrestling',
  'Writing',
  'Wuxia',
  'Yakuza',
  'Yandere',
  'Youkai',
  'Zombie',
  'Vertical Video',
  ...($settings.adult === 'hentai' ? [
    'Ahegao',
    'Anal Sex',
    'Armpits',
    'Ashikoki',
    'Asphyxiation',
    'Bondage',
    'Boobjob',
    'Cervix Penetration',
    'Cheating',
    'Cumflation',
    'Cunnilingus',
    'Deepthroat',
    'Defloration',
    'DILF',
    'Double Penetration',
    'Erotic Piercings',
    'Facial',
    'Feet',
    'Fellatio',
    'Femdom',
    'Fingering',
    'Fisting',
    'Flat Chest',
    'Futanari',
    'Group Sex',
    'Hair Pulling',
    'Handjob',
    'Hypersexuality',
    'Inseki',
    'Irrumatio',
    'Lactation',
    'Large Breasts',
    'Male Pregnancy',
    'Masochism',
    'Masturbation',
    'Mating Press',
    'MILF',
    'Nakadashi',
    'Netorare',
    'Netorase',
    'Netori',
    'Oyakodon',
    'Pet Play',
    'Prostitution',
    'Public Sex',
    'Rimjob',
    'Scat',
    'Scissoring',
    'Sex Toys',
    'Shimaidon',
    'Sixty-nine',
    'Squirting',
    'Sumata',
    'Swapping',
    'Sweat',
    'Tentacles',
    'Threesome',
    'Virginity',
    'Vore',
    'Voyeur',
    'Zoophilia'
  ] : [])
])

export function getAiringInfo(airingAt) {
  if (!airingAt) return null
  if (airingAt.delayedIndefinitely) return { time: 'Suspended', episode: airingAt.episode }
  const airingIn = (airingAt.time.getTime() - Date.now()) / 1000
  return { time: countdown(airingIn), episode: airingAt.episode.replace('{suffix}', (airingIn <= 0 ? 'out for' : 'in')) }
}

export function episode(media, variables) {
  const entry = variables?.hideSubs && airingSchedule.dubAiring.value?.find(entry => entry.media?.media?.id === media.id)
  const nodes = variables?.hideSubs ? entry?.media?.media?.airingSchedule?.nodes : media?.airingSchedule?.nodes

  if (!nodes || nodes.length === 0) return `Episode 1 {suffix}`
  if (entry?.delayedIndefinitely && nodes[0]) return `Episode ${nodes[0].episode} is`
  if (nodes.length === 1) return `Episode ${nodes[0].episode} {suffix}`

  const firstEpisode = nextAiring(nodes, variables)?.episode
  const firstAiring = nodes.find(node => node.episode === firstEpisode)
  const matchingNodes = nodes.filter(node => new Date(variables?.hideSubs ? node.airingAt : node.airingAt * 1000).getTime() === new Date(variables?.hideSubs ? firstAiring.airingAt : firstAiring.airingAt * 1000).getTime())
  const lastEpisode = Math.max(...matchingNodes.map(node => node.episode))
  return `Episode ${firstEpisode === lastEpisode ? `${firstEpisode}` : `${firstEpisode} ~ ${lastEpisode}`} {suffix}`
}

export function airingAt(media, variables) {
  if (variables?.hideSubs) {
    const entry = airingSchedule.dubAiring.value.find((entry) => entry.media?.media?.id === media.id)
    if (entry?.delayedIndefinitely) return { delayedIndefinitely: true, time: 'Suspended', episode: episode(media, variables) }
    const airingAt = nextAiring(entry?.media?.media?.airingSchedule?.nodes, variables)?.airingAt
    return airingAt ? { time: new Date(airingAt), episode: episode(media, variables) } : null
  }
  const airingAt = nextAiring(media.airingSchedule?.nodes, variables)?.airingAt
  return airingAt ? { time: new Date(airingAt * 1000), episode: episode(media, variables) } : null
}
