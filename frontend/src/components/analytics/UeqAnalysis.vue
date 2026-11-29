<script setup>
import { computed, ref, watch } from 'vue'
import { deviation, mean } from 'd3'
import UeqChart from '@/components/analytics/UeqChart.vue'
import {
  responseCell,
  scoreResponse,
  scoreScales,
  validResponse,
} from '@/utility/ueq'

const props = defineProps({
  dataset: { type: Object, required: true },
  questionnaire: { type: Object, required: true },
})
const emit = defineEmits(['edit'])
const conditions = computed(() => [...props.questionnaire.conditions.keys()])
const condition = ref(conditions.value[0])
const baseline = ref(conditions.value[0])
const comparison = ref(conditions.value[1] ?? '')
const page = ref(0)
const pageSize = 8
const pending = ref(false)
const error = ref('')
const results = ref(null)
const format = new Intl.NumberFormat(undefined, { maximumSignificantDigits: 5 })
const ids = computed(() => [
  ...props.questionnaire.conditions.get(condition.value),
])
const visibleIds = computed(() =>
  ids.value.slice(page.value * pageSize, (page.value + 1) * pageSize),
)

const { instrument } = props.questionnaire
const { items } = instrument
const isFull = instrument.name === 'UEQ'
const scales = Object.keys(instrument.scales)
const scaleLabels = isFull
  ? [...scales, 'Pragmatic', 'Hedonic']
  : ['Overall', 'Pragmatic', 'Hedonic']
const testScales = isFull ? scaleLabels : scales
const itemLabels = items.map(([left, right]) => `${left} – ${right}`)

function scaleLabel(scale) {
  return ['Pragmatic', 'Hedonic'].includes(scale) ? `${scale} quality` : scale
}

function response(group, id, item) {
  const [row, column] = responseCell(props.questionnaire, group, id, item)
  return props.dataset.rows[row]?.[column] ?? ''
}

const scoresByCondition = computed(
  () =>
    new Map(
      [...props.questionnaire.conditions].map(([group, participants]) => [
        group,
        new Map(
          [...participants].map(id => [
            id,
            scoreScales(
              instrument,
              items.map((_, item) => response(group, id, item)),
            ),
          ]),
        ),
      ]),
    ),
)

const invalidCount = computed(() => {
  const { columns, wide } = props.questionnaire
  const indices = wide
    ? items.map((_, index) => columns[String(index + 1)])
    : [columns.position_1_to_7]
  return props.dataset.rows.reduce(
    (total, row) =>
      total +
      indices.filter(index => row[index] !== '' && !validResponse(row[index]))
        .length,
    0,
  )
})

const pairs = computed(() =>
  testScales.map(scale => {
    if (!comparison.value || comparison.value === baseline.value) return []
    const first = scoresByCondition.value.get(comparison.value)
    const second = scoresByCondition.value.get(baseline.value)
    return [...first].flatMap(([id, scores]) => {
      const other = second.get(id)?.[scale] ?? null
      return scores[scale] === null || other === null
        ? []
        : [[scores[scale], other]]
    })
  }),
)

function chartScore(values, showInterval = false) {
  const count = values.length
  return {
    mean: mean(values) ?? null,
    count,
    margin:
      showInterval && count > 1
        ? (1.95996398454 * deviation(values)) / Math.sqrt(count)
        : null,
  }
}

const conditionSeries = computed(() =>
  [...new Set([baseline.value, comparison.value].filter(Boolean))].map(
    group => ({
      label: group,
      scores: scaleLabels.map(scale =>
        chartScore(
          [...scoresByCondition.value.get(group).values()]
            .map(scores => scores[scale])
            .filter(value => value !== null),
          true,
        ),
      ),
    }),
  ),
)
const showConditionChart = computed(
  () =>
    (conditions.value.length === 1 || baseline.value !== comparison.value) &&
    conditionSeries.value.some(group =>
      group.scores.some(score => score.count),
    ),
)

const itemSeries = computed(() => [
  {
    label: condition.value,
    scores: items.map((_, item) =>
      chartScore(
        ids.value
          .map(id =>
            scoreResponse(
              instrument,
              item,
              response(condition.value, id, item),
            ),
          )
          .filter(value => value !== null),
      ),
    ),
  },
])

watch(condition, () => {
  page.value = 0
})
watch([() => props.dataset, baseline, comparison], () => {
  results.value = null
  error.value = ''
})

function display(value) {
  return value == null ? '—' : format.format(value)
}

async function compare() {
  pending.value = true
  results.value = null
  error.value = ''
  try {
    results.value = await Promise.all(
      pairs.value.map(async sample => {
        if (sample.length < 2) return null
        const response = await fetch('/api/stats/describe', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            samples: [sample.map(pair => pair[0]), sample.map(pair => pair[1])],
            test: 'paired',
            pairs: sample,
          }),
        })
        if (
          !response.headers.get('content-type')?.includes('application/json')
        ) {
          throw new Error('The stats service is unavailable. Try again.')
        }
        const data = await response.json()
        if (!response.ok)
          throw new Error(
            data.error || 'The comparison could not be calculated.',
          )
        return data
      }),
    )
  } catch (err) {
    error.value = err.message
  } finally {
    pending.value = false
  }
}
</script>

<template>
  <p class="mb-3" id="ueqs-response-help">
    Enter whole numbers from 1 (left anchor) to 7 (right anchor).
    <template v-if="isFull">
      Scores range from −3 to +3 after reverse-scoring positive left anchors.
      Each scale averages its valid responses. Pragmatic and hedonic quality
      average their respective scale scores when all contributing scales are
      available.
    </template>
    <template v-else>
      Each quality score averages four centered responses on a −3 to +3 scale.
      Blank or invalid responses leave that quality score unavailable.
    </template>
  </p>
  <v-select
    v-model="condition"
    :items="conditions"
    label="Condition to edit"
    variant="outlined"
    density="compact"
    hide-details
    class="condition-select mb-3"
  />
  <v-alert v-if="invalidCount" type="warning" variant="tonal" class="mb-3">
    {{ invalidCount }} responses need a whole number from 1 to 7 or a blank.
  </v-alert>
  <v-table density="compact" class="response-table">
    <caption class="text-left mb-2">
      Item responses and quality scores for
      {{
        condition
      }}
    </caption>
    <thead>
      <tr>
        <th scope="col">Item</th>
        <th v-for="id in visibleIds" :key="id" scope="col">
          <span :title="id">{{ questionnaire.participants.get(id) }}</span>
        </th>
      </tr>
    </thead>
    <tbody>
      <tr v-for="([left, right], item) in items" :key="item">
        <th scope="row">{{ item + 1 }}. {{ left }} – {{ right }}</th>
        <td v-for="id in visibleIds" :key="id">
          <input
            :key="condition"
            type="text"
            inputmode="numeric"
            class="response-input"
            :value="response(condition, id, item)"
            :aria-label="`${questionnaire.participants.get(id)}, ${condition}, item ${item + 1}: ${left} to ${right}`"
            aria-describedby="ueqs-response-help"
            :aria-invalid="
              response(condition, id, item) !== '' &&
              !validResponse(response(condition, id, item))
            "
            :readonly="pending"
            @input="emit('edit', condition, id, item, $event.target.value)"
          />
        </td>
      </tr>
      <tr v-for="scale in testScales" :key="scale" class="font-weight-bold">
        <th scope="row">{{ scaleLabel(scale) }}</th>
        <td v-for="id in visibleIds" :key="id">
          {{ display(scoresByCondition.get(condition).get(id)[scale]) }}
        </td>
      </tr>
    </tbody>
  </v-table>
  <div
    v-if="ids.length > pageSize"
    class="d-flex flex-wrap align-center ga-2 mt-2"
  >
    <v-btn variant="text" :disabled="page === 0" @click="page--"
      >Previous participants</v-btn
    >
    <span role="status"
      >{{ page * pageSize + 1 }}–{{ page * pageSize + visibleIds.length }} of
      {{ ids.length }}</span
    >
    <v-btn
      variant="text"
      :disabled="(page + 1) * pageSize >= ids.length"
      @click="page++"
      >Next participants</v-btn
    >
  </div>

  <section
    v-if="conditions.length > 1"
    aria-labelledby="ueqs-comparison"
    class="mt-6"
  >
    <h3 id="ueqs-comparison" class="text-h6 mb-2">Compare conditions</h3>
    <p class="mb-3">
      Two-sided paired t-tests use participants with a score in both conditions
      for each scale. Differences are comparison minus baseline.
    </p>
    <div class="d-flex flex-wrap ga-3 mb-3">
      <v-select
        v-model="baseline"
        :items="conditions"
        label="Baseline condition"
        :disabled="pending"
        variant="outlined"
        density="compact"
        hide-details
      />
      <v-select
        v-model="comparison"
        :items="conditions"
        label="Comparison condition"
        :disabled="pending"
        variant="outlined"
        density="compact"
        hide-details
      />
    </div>
    <p v-if="baseline === comparison" class="mb-3">
      Choose two different conditions.
    </p>
    <p v-else class="mb-3" role="status">
      Complete pairs ·
      {{
        testScales
          .map((scale, index) => `${scale} ${pairs[index].length}`)
          .join(' · ')
      }}. Each test requires at least two complete pairs.
    </p>
    <v-btn
      color="primary"
      :loading="pending"
      :disabled="!pairs.some(sample => sample.length >= 2)"
      @click="compare"
    >
      Run paired t-tests
    </v-btn>
    <v-alert v-if="error" type="error" variant="tonal" class="mt-3">{{
      error
    }}</v-alert>
    <v-table v-if="results" density="compact" class="mt-3">
      <caption class="text-left mb-2">
        Paired results for
        {{
          comparison
        }}
        minus
        {{
          baseline
        }}
      </caption>
      <thead>
        <tr>
          <th scope="col">Quality</th>
          <th scope="col">Pairs</th>
          <th scope="col">{{ baseline }} mean</th>
          <th scope="col">{{ comparison }} mean</th>
          <th scope="col">Mean difference</th>
          <th scope="col">95% CI</th>
          <th scope="col">p-value</th>
        </tr>
      </thead>
      <tbody>
        <tr v-for="(result, index) in results" :key="testScales[index]">
          <th scope="row">{{ scaleLabel(testScales[index]) }}</th>
          <td>{{ pairs[index].length }}</td>
          <template v-if="result">
            <td>{{ display(result.summaries[1].mean) }}</td>
            <td>{{ display(result.summaries[0].mean) }}</td>
            <td>{{ display(result.comparison.mean_difference) }}</td>
            <td>
              {{
                result.comparison.ci_low === null
                  ? 'Unavailable'
                  : `${display(result.comparison.ci_low)} to ${display(result.comparison.ci_high)}`
              }}
            </td>
            <td>
              {{
                result.comparison.p_value === null
                  ? 'Unavailable'
                  : display(result.comparison.p_value)
              }}
            </td>
          </template>
          <td v-else colspan="5">Fewer than two complete pairs</td>
        </tr>
      </tbody>
    </v-table>
  </section>
  <UeqChart
    v-show="showConditionChart"
    :title="
      conditions.length > 1 ? 'Mean scores by condition' : 'Mean scale scores'
    "
    description="Means use the available participant scores for each condition and scale. Whiskers show approximate 95% confidence intervals where at least two scores are available."
    :labels="scaleLabels.map(scaleLabel)"
    :series="conditionSeries"
    :filename="`fulcrum-${isFull ? 'ueq' : 'ueqs'}-condition-means.png`"
  />
  <p v-if="baseline !== comparison && !showConditionChart" class="mt-3">
    Enter enough responses to score at least one scale and show the chart.
  </p>
  <UeqChart
    v-show="itemSeries[0].scores.some(score => score.count)"
    :title="`Mean item scores for ${condition}`"
    description="Means use the valid responses for each item in the condition selected above."
    :labels="itemLabels"
    :series="itemSeries"
    :filename="`fulcrum-${isFull ? 'ueq' : 'ueqs'}-item-means.png`"
    item-chart
  />
</template>

<style scoped>
.condition-select {
  max-width: 22rem;
}

.response-table :deep(th:first-child) {
  background: rgb(var(--v-theme-surface));
  position: sticky;
  left: 0;
  z-index: 1;
  min-width: 12rem;
}

.response-input {
  border: 1px solid rgba(var(--v-theme-on-surface), 0.45);
  border-radius: 4px;
  color: inherit;
  width: 3rem;
  min-height: 2rem;
  padding: 0.25rem;
  text-align: center;
}

.response-input:focus-visible {
  outline: 2px solid rgb(var(--v-theme-primary));
  outline-offset: 2px;
}

.response-input[aria-invalid='true'] {
  border: 2px solid rgb(var(--v-theme-error));
}
</style>
