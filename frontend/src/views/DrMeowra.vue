<script setup>
import { computed, onBeforeUnmount, ref } from 'vue'
import meowra from '@/assets/images/dr-meowra-swimsuit.png'
import blondePlaid from '@/assets/images/catgirls/blonde-plaid.webp'
import meowraDesk from '@/assets/images/catgirls/meowra-desk.webp'
import meowraSkirt from '@/assets/images/catgirls/meowra-skirt.webp'
import northstar from '@/assets/images/catgirls/northstar-swimsuit.webp'
import nyala from '@/assets/images/catgirls/nyala-swimsuit.webp'
import nyxPeaceSign from '@/assets/images/catgirls/nyx-peace-sign.webp'
import nyxSwimsuit from '@/assets/images/catgirls/nyx-swimsuit.webp'
import brightNya from '@/assets/audio/catgirls/20_nyaaaa.wav'
import softNya from '@/assets/audio/catgirls/21_nyaaaa.wav'
import shortNya from '@/assets/audio/catgirls/22_nyaa.wav'
import meow from '@/assets/audio/catgirls/23_meow.wav'
import nyaTakeOne from '@/assets/audio/catgirls/05_nya_extra_take_1.wav'
import nyaTakeTwo from '@/assets/audio/catgirls/06_nya_extra_take_2.wav'
import nyaTakeThree from '@/assets/audio/catgirls/07_nya_extra_take_3.wav'

const scenes = [
  {
    title: 'Dr. Meowra’s day off',
    image: meowra,
    alt: 'Dr. Meowra relaxing on a deck by the sea',
    voice: meow,
    line: 'Meow!',
    quote: 'How did you get here? I’m on vacation, meow!',
  },
  {
    title: 'Dr. Nyala at the seaside',
    image: nyala,
    alt: 'Dr. Nyala sitting beside a drink on a sunny deck',
    voice: meow,
    line: 'Meow!',
    quote: 'Meowvelous! You found my favorite spot by the sea.',
  },
  {
    title: 'Northstar’s beach reading',
    image: northstar,
    alt: 'Northstar reclining on a deck beside a book',
    voice: nyaTakeOne,
    line: 'Nya!',
    quote:
      'Meowtastic! How did you find me? I was just getting to the good part.',
  },
  {
    title: 'Nyx by the water',
    image: nyxSwimsuit,
    alt: 'Nyx lounging by the water beneath palm leaves',
    voice: softNya,
    line: 'Nyaaaa!',
    quote: 'Nyaaa, you found my hiding spot. Pull up a chair!',
  },
  {
    title: 'A quiet afternoon',
    image: blondePlaid,
    alt: 'A blushing blonde catgirl in red plaid and blue shorts',
    voice: shortNya,
    line: 'Nyaa!',
    quote: 'Nyaa! You caught me taking a little afternoon break.',
  },
  {
    title: 'Nyx says hi',
    image: nyxPeaceSign,
    alt: 'Nyx flashing a peace sign while sitting on the grass',
    voice: brightNya,
    line: 'Nyaaaa!',
    quote: 'Nyaaa! You found me out here, too. Want to join me in the sun?',
  },
  {
    title: 'Dr. Meowra’s last email',
    image: meowraDesk,
    alt: 'Dr. Meowra in her lab coat, sitting at her desk',
    voice: nyaTakeTwo,
    line: 'Nya!',
    quote:
      'Good job finding me, meow! One last email, then I’m back on vacation.',
  },
  {
    title: 'Dr. Meowra is off the clock',
    image: meowraSkirt,
    alt: 'Dr. Meowra wearing glasses and a lab coat over a dark skirt',
    voice: nyaTakeThree,
    line: 'Nya!',
    quote: 'Very nice, nya! The lab can wait. I’m headed back to the beach.',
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
          <p class="scene-quote">“{{ scene.quote }}”</p>
        </div>
        <audio
          ref="audio"
          :src="scene.voice"
          preload="none"
          @play="playing = true"
          @pause="playing = false"
          @ended="playing = false"
        />
        <v-btn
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
          Back to Stats Engine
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
.scene-quote {
  margin-block: 1rem 1.5rem;
}
@media (max-width: 660px) {
  .meowra-card {
    grid-template-columns: 1fr;
  }
}
</style>
