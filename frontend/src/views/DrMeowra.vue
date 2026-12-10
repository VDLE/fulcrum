<script setup>
import { computed, onBeforeUnmount, ref } from 'vue'
import labPortrait from '@/assets/images/catgirls/meowra-gallery/lab-portrait.webp'
import presenting from '@/assets/images/catgirls/meowra-gallery/presenting.webp'
import pointing from '@/assets/images/catgirls/meowra-gallery/pointing.webp'
import thinking from '@/assets/images/catgirls/meowra-gallery/thinking.webp'
import writing from '@/assets/images/catgirls/meowra-gallery/writing.webp'
import atTheDesk from '@/assets/images/catgirls/meowra-gallery/at-the-desk.webp'
import fulcrumBook from '@/assets/images/catgirls/meowra-gallery/fulcrum-book.webp'
import fulcrumBookPortrait from '@/assets/images/catgirls/meowra-gallery/fulcrum-book-portrait.webp'
import lightAndDark from '@/assets/images/catgirls/meowra-gallery/light-and-dark.webp'
import labCoatAndSkirt from '@/assets/images/catgirls/meowra-gallery/lab-coat-and-skirt.webp'
import burgundySkirt from '@/assets/images/catgirls/meowra-gallery/burgundy-skirt.webp'
import gothPlaid from '@/assets/images/catgirls/meowra-gallery/goth-plaid.webp'
import seatedPlaid from '@/assets/images/catgirls/meowra-gallery/seated-plaid.webp'
import brightNya from '@/assets/audio/catgirls/20_nyaaaa.wav'
import softNya from '@/assets/audio/catgirls/21_nyaaaa.wav'
import shortNya from '@/assets/audio/catgirls/22_nyaa.wav'
import meow from '@/assets/audio/catgirls/23_meow.wav'
import nyaTakeOne from '@/assets/audio/catgirls/05_nya_extra_take_1.wav'
import nyaTakeTwo from '@/assets/audio/catgirls/06_nya_extra_take_2.wav'
import nyaTakeThree from '@/assets/audio/catgirls/07_nya_extra_take_3.wav'

const scenes = [
  {
    title: 'Dr. Meowra in the lab',
    image: labPortrait,
    alt: 'Dr. Meowra holding a clipboard and a gold pen',
    voice: meow,
    line: 'Meow!',
  },
  {
    title: 'Presenting',
    image: presenting,
    alt: 'Dr. Meowra in a presentation pose',
    voice: brightNya,
    line: 'Nyaaaa!',
  },
  {
    title: 'Pointing with a pen',
    image: pointing,
    alt: 'Dr. Meowra holding a clipboard and pointing to the left with a gold pen',
    voice: nyaTakeOne,
    line: 'Nya!',
  },
  {
    title: 'Thinking it through',
    image: thinking,
    alt: 'Dr. Meowra in a thoughtful pose',
    voice: softNya,
    line: 'Nyaaaa!',
  },
  {
    title: 'Taking notes',
    image: writing,
    alt: 'Dr. Meowra writing with a pen',
    voice: shortNya,
    line: 'Nyaa!',
  },
  {
    title: 'At the desk',
    image: atTheDesk,
    alt: 'Dr. Meowra sitting at her desk in a lab coat',
    voice: nyaTakeTwo,
    line: 'Nya!',
  },
  {
    title: 'The Fulcrum book',
    image: fulcrumBook,
    alt: 'Dr. Meowra with the Fulcrum book',
    voice: nyaTakeThree,
    line: 'Nya!',
  },
  {
    title: 'Another look at the Fulcrum book',
    image: fulcrumBookPortrait,
    alt: 'An alternate illustration of Dr. Meowra with the Fulcrum book',
    voice: meow,
    line: 'Meow!',
  },
  {
    title: 'Light and dark',
    image: lightAndDark,
    alt: 'Dr. Meowra in a light and dark theme illustration',
    voice: softNya,
    line: 'Nyaaaa!',
  },
  {
    title: 'Lab coat and skirt',
    image: labCoatAndSkirt,
    alt: 'Dr. Meowra wearing glasses and a lab coat over a dark skirt',
    voice: nyaTakeOne,
    line: 'Nya!',
  },
  {
    title: 'Burgundy and gold',
    image: burgundySkirt,
    alt: 'Dr. Meowra lifting her glasses in a burgundy skirt and black thigh-highs',
    voice: brightNya,
    line: 'Nyaaaa!',
  },
  {
    title: 'Goth plaid and flannel',
    image: gothPlaid,
    alt: 'Dr. Meowra wearing a dark flannel, plaid skirt, and lace-up boots',
    voice: nyaTakeTwo,
    line: 'Nya!',
  },
  {
    title: 'Crop top and plaid',
    image: seatedPlaid,
    alt: 'Dr. Meowra seated in a black crop top, plaid skirt, and white lab coat',
    voice: shortNya,
    line: 'Nyaa!',
  },
]

const index = ref(0)
const scene = computed(() => scenes[index.value])
const audio = ref(null)
const playing = ref(false)
const audioError = ref(false)

onBeforeUnmount(() => audio.value?.pause())

function move(offset) {
  audio.value?.pause()
  playing.value = false
  audioError.value = false
  index.value = (index.value + offset + scenes.length) % scenes.length
}

async function playVoice() {
  const player = audio.value
  if (!player) return
  if (playing.value) {
    player.pause()
    return
  }
  audioError.value = false
  try {
    await player.play()
  } catch (error) {
    if (error.name !== 'AbortError') audioError.value = true
  }
}
</script>

<template>
  <v-container class="meowra-page py-8">
    <v-card class="meowra-card" variant="outlined">
      <img :src="scene.image" :alt="scene.alt" class="meowra-portrait" />
      <div class="meowra-copy">
        <div aria-live="polite" aria-atomic="true">
          <h1>{{ scene.title }}</h1>
        </div>
        <audio
          :key="index"
          ref="audio"
          :src="scene.voice"
          preload="none"
          @play="playing = true"
          @pause="playing = false"
          @ended="playing = false"
        />
        <v-btn
          class="mt-4"
          color="primary"
          :prepend-icon="playing ? 'mdi-pause' : 'mdi-volume-high'"
          :aria-label="
            playing ? 'Pause voice line' : `Play voice line: ${scene.line}`
          "
          @click="playVoice"
        >
          {{ playing ? 'Pause voice line' : 'Play voice line' }}
        </v-btn>
        <p v-if="audioError" class="text-error text-body-2 mt-2" role="status">
          Couldn’t play this clip. Try again.
        </p>
        <div
          class="d-flex align-center ga-2 my-4"
          role="group"
          aria-label="Gallery navigation"
        >
          <v-btn
            icon="mdi-chevron-left"
            variant="outlined"
            size="small"
            aria-label="Previous picture"
            @click="move(-1)"
          />
          <span class="text-body-2">{{ index + 1 }} / {{ scenes.length }}</span>
          <v-btn
            icon="mdi-chevron-right"
            variant="outlined"
            size="small"
            aria-label="Next picture"
            @click="move(1)"
          />
        </div>
        <v-btn
          :to="{ name: 'StatsEngine' }"
          prepend-icon="mdi-arrow-left"
          variant="outlined"
        >
          Back to research workspace
        </v-btn>
      </div>
    </v-card>
  </v-container>
</template>

<style scoped>
.meowra-page {
  max-width: 62rem;
}
.meowra-card {
  display: grid;
  grid-template-columns: minmax(0, 3fr) minmax(0, 2fr);
  background: rgb(var(--v-theme-surface));
  color: rgb(var(--v-theme-on-surface));
  border-radius: 16px;
}
.meowra-portrait {
  display: block;
  width: 100%;
  aspect-ratio: 1;
  object-fit: contain;
}
.meowra-copy {
  align-self: center;
  padding: clamp(1.25rem, 4vw, 3rem);
}
h1 {
  font-size: clamp(1.65rem, 4vw, 2.75rem);
  line-height: 1.12;
}
@media (max-width: 660px) {
  .meowra-card {
    grid-template-columns: 1fr;
  }
}
</style>
