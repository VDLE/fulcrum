<script setup>
import { computed, ref, watch } from 'vue'
import { deviation, mean } from 'd3'
import UeqsChart from '@/components/analytics/UeqsChart.vue'
import {
  dimensions,
  items,
  responseKey,
  scoreDimension,
  validResponse,
} from '@/utility/ueqs'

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

function response(group, id, item) {
  const { responses, columns } = props.questionnaire
  const index = responses.get(responseKey(group, id, item))
  return props.dataset.rows[index]?.[columns.position_1_to_7] ?? ''
}

function score(group, id, dimension) {
  return scoreDimension(
    items.map((_, item) => response(group, id, item)),
    dimension,
  )
}

const invalidCount = computed(
  () =>
    props.dataset.rows.filter(row => {
      const value = row[props.questionnaire.columns.position_1_to_7]
      return value !== '' && !validResponse(value)
    }).length,
)

const pairs = computed(() =>
  dimensions.map((_, dimension) => {
    if (!comparison.value || comparison.value === baseline.value) return []
    return [...props.questionnaire.participants.keys()]
      .map(id => [
        score(comparison.value, id, dimension),
        score(baseline.value, id, dimension),
      ])
      .filter(pair => pair.every(value => value !== null))
  }),
)

const scaleLabels = ['Overall', 'Pragmatic quality', 'Hedonic quality']
const itemLabels = items.map(([left, right]) => `${left} – ${right}`)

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
    group => {
      const scales = scaleLabels.map(() => [])
      for (const id of props.questionnaire.conditions.get(group)) {
        const pragmatic = score(group, id, 0)
        const hedonic = score(group, id, 1)
        if (pragmatic !== null && hedonic !== null)
          scales[0].push((pragmatic + hedonic) / 2)
        if (pragmatic !== null) scales[1].push(pragmatic)
        if (hedonic !== null) scales[2].push(hedonic)
      }
      return {
        label: group,
        scores: scales.map(values => chartScore(values, true)),
      }
    },
  ),
)
const showConditionChart = computed(
  () =>
    baseline.value !== comparison.value &&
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
          .map(id => response(condition.value, id, item))
          .filter(validResponse)
          .map(value => Number(value) - 4),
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
    Enter whole numbers from 1 (left anchor) to 7 (right anchor). Each quality
    score averages four centered responses on a −3 to +3 scale. Blank or invalid
    responses leave that quality score unavailable.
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
      <template v-for="(dimension, index) in dimensions" :key="dimension">
        <tr
          v-for="([left, right], offset) in items.slice(
            index * 4,
            index * 4 + 4,
          )"
          :key="left"
        >
          <th scope="row">
            {{ index * 4 + offset + 1 }}. {{ left }} – {{ right }}
          </th>
          <td v-for="id in visibleIds" :key="id">
            <input
              :key="condition"
              type="text"
              inputmode="numeric"
              class="response-input"
              :value="response(condition, id, index * 4 + offset)"
              :aria-label="`${questionnaire.participants.get(id)}, ${condition}, item ${index * 4 + offset + 1}: ${left} to ${right}`"
              aria-describedby="ueqs-response-help"
              :aria-invalid="
                response(condition, id, index * 4 + offset) !== '' &&
                !validResponse(response(condition, id, index * 4 + offset))
              "
              :readonly="pending"
              @input="
                emit(
                  'edit',
                  condition,
                  id,
                  index * 4 + offset,
                  $event.target.value,
                )
              "
            />
          </td>
        </tr>
        <tr class="font-weight-bold">
          <th scope="row">{{ dimension }} quality</th>
          <td v-for="id in visibleIds" :key="id">
            {{ display(score(condition, id, index)) }}
          </td>
        </tr>
      </template>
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
      Two-sided paired t-tests use participants with complete scores in both
      conditions for each quality. Differences are comparison minus baseline.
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
      Complete pairs · Pragmatic {{ pairs[0].length }} · Hedonic
      {{ pairs[1].length }}. Each test requires at least two complete pairs.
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
        <tr v-for="(result, index) in results" :key="dimensions[index]">
          <th scope="row">{{ dimensions[index] }}</th>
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
    <UeqsChart
      v-show="showConditionChart"
      title="Mean scores by condition"
      description="Means use the available complete scores for each condition and scale. Whiskers show approximate 95% confidence intervals where at least two scores are available."
      :labels="scaleLabels"
      :series="conditionSeries"
      filename="fulcrum-ueqs-condition-comparison.png"
    />
    <p v-if="baseline !== comparison && !showConditionChart" class="mt-3">
      Complete the responses for at least one quality score to show the
      comparison chart.
    </p>
  </section>
  <UeqsChart
    v-show="itemSeries[0].scores.some(score => score.count)"
    :title="`Mean item scores for ${condition}`"
    description="Means use the valid responses for each item in the condition selected above."
    :labels="itemLabels"
    :series="itemSeries"
    filename="fulcrum-ueqs-item-means.png"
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
