<script setup>
import { computed } from 'vue'
import { deviation, mean, median } from 'd3'
import { agreement } from '@/utility/ratingQuestionnaires'

const props = defineProps({
  questionnaire: { type: Object, required: true },
  charts: Boolean,
})
const sus = computed(() => props.questionnaire.format === 'sus')
const groups = computed(() =>
  [...props.questionnaire.conditions].map(([condition, group]) => {
    const scores = group.scores.flatMap(({ score }) =>
      score === null ? [] : [score],
    )
    return {
      condition,
      ...group,
      count: scores.length,
      average: mean(scores),
      median: median(scores),
      std: deviation(scores),
    }
  }),
)
const palette = ['#a62d3c', '#d57764', '#76727d', '#459991', '#166c61']
const number = new Intl.NumberFormat(undefined, { maximumFractionDigits: 2 })
const format = value => (value == null ? '—' : number.format(value))
</script>

<template>
  <template v-if="charts">
    <h2 class="text-h6 mb-3">Likert response distributions</h2>
    <ul class="d-flex flex-wrap ga-3 mb-4 list-unstyled">
      <li
        v-for="(label, index) in agreement"
        :key="label"
        class="d-flex align-center ga-2"
      >
        <span
          class="swatch"
          :style="{ backgroundColor: palette[index] }"
          aria-hidden="true"
        />
        {{ label }}
      </li>
    </ul>
    <section v-for="group in groups" :key="group.condition" class="mb-4">
      <h3 class="text-subtitle-1 font-weight-bold">{{ group.condition }}</h3>
      <template v-if="group.composite && group.count">
        <p class="mt-2">
          Mean combined score {{ format(group.average) }} / 5 · n={{
            group.count
          }}
        </p>
        <meter
          :value="group.average"
          min="1"
          max="5"
          :aria-label="'Mean combined score for ' + group.condition"
        />
      </template>
      <div v-for="item in group.items" :key="item.number" class="mt-2">
        <p>{{ item.title }} · n={{ item.total }}</p>
        <div
          v-if="item.total"
          class="rating-bar"
          role="img"
          :aria-label="
            agreement
              .map(
                (label, index) => `${label}: ${item.counts[index]} responses`,
              )
              .join(', ')
          "
        >
          <div
            v-for="(count, index) in item.counts"
            :key="index"
            :style="{
              width: `${(100 * count) / item.total}%`,
              backgroundColor: palette[index],
            }"
            :title="`${agreement[index]}: ${count} (${format((100 * count) / item.total)}%)`"
          />
        </div>
      </div>
    </section>
  </template>

  <template v-else>
    <p v-if="sus" class="mb-3">
      SUS scores range from 0 to 100. Each score requires all ten responses.
    </p>
    <p v-else class="mb-3">
      Item summaries use the recorded agreement ratings. When combined scoring
      is enabled, the participant score is the mean of all items after reversing
      keyed items.
    </p>
    <section v-for="group in groups" :key="group.condition" class="mb-5">
      <h3 class="text-subtitle-1 font-weight-bold mb-2">
        {{ group.condition }}
      </h3>
      <v-table v-if="!sus" density="compact">
        <thead>
          <tr>
            <th scope="col">Statement</th>
            <th
              v-for="(label, index) in agreement"
              :key="label"
              scope="col"
              :title="label"
            >
              {{ index + 1 }}
            </th>
            <th scope="col">Valid</th>
            <th scope="col">Missing</th>
            <th scope="col">Median category</th>
          </tr>
        </thead>
        <tbody>
          <tr v-for="item in group.items" :key="item.number">
            <th scope="row">{{ item.title }}</th>
            <td v-for="(count, index) in item.counts" :key="index">
              {{ count }}
            </td>
            <td>{{ item.total }}</td>
            <td>{{ group.scores.length - item.total }}</td>
            <td>{{ item.median }}</td>
          </tr>
        </tbody>
      </v-table>
      <template v-if="sus || group.composite">
        <p class="my-3">
          {{ group.count }} of {{ group.scores.length }} responses scored · Mean
          {{ format(group.average) }} · Median {{ format(group.median) }} ·
          Sample SD {{ format(group.std) }}
        </p>
        <details>
          <summary>Participant scores</summary>
          <v-table density="compact">
            <thead>
              <tr>
                <th scope="col">Participant</th>
                <th scope="col">
                  {{ sus ? 'SUS score' : 'Mean score (1–5)' }}
                </th>
                <th v-if="!sus" scope="col">
                  Sum ({{ group.items.length }}–{{ 5 * group.items.length }})
                </th>
              </tr>
            </thead>
            <tbody>
              <tr v-for="row in group.scores" :key="row.participant">
                <th scope="row">{{ row.participant }}</th>
                <td>
                  {{ row.score === null ? 'Incomplete' : format(row.score) }}
                </td>
                <td v-if="!sus">
                  {{
                    row.score === null
                      ? '—'
                      : Math.round(row.score * group.items.length)
                  }}
                </td>
              </tr>
            </tbody>
          </v-table>
        </details>
      </template>
    </section>
  </template>
</template>

<style scoped>
.rating-bar {
  display: flex;
  min-height: 1.25rem;
  overflow: hidden;
  border-radius: 0.2rem;
}
.swatch {
  width: 1em;
  height: 1em;
  border-radius: 0.2rem;
}
</style>
