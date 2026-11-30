<script setup>
import { computed, ref, watch } from 'vue'
import { group, mean } from 'd3'
import StatsChartCanvas from './StatsChartCanvas.vue'
import DashboardSummaryCard from './DashboardSummaryCard.vue'
import {
  detectExperimentFields,
  durationUnit,
  experimentAverages,
  experimentFields,
  experimentTrials,
} from '@/utility/csvExperiment'

const props = defineProps({
  dataset: { type: Object, required: true },
  testResult: { type: Object, default: null },
})
const mapping = ref({})
const unit = ref('s')
const fileOrder = ref(false)
const configuration = ref([])
const active = ref(false)
const curveMetric = ref(null)
const performanceMetric = ref(null)
const comparison = ref(null)
const curveTask = ref(null)
const xMetric = ref(null)
const yMetric = ref(null)

watch(
  () => props.dataset,
  table => {
    const detected = detectExperimentFields(table.fields)
    mapping.value = detected
    fileOrder.value = false
    curveTask.value = null
    active.value =
      detected.participant !== null &&
      detected.duration !== null &&
      (detected.task !== null ||
        detected.condition !== null ||
        detected.order !== null)
    configuration.value = []
  },
  { immediate: true },
)

watch(
  [() => props.dataset, () => mapping.value.duration],
  ([table, index]) => {
    unit.value = durationUnit(table.fields[index])
  },
  { immediate: true },
)

const trials = computed(() =>
  active.value
    ? experimentTrials(
        props.dataset.rows,
        mapping.value,
        unit.value,
        fileOrder.value,
      )
    : [],
)
const participants = computed(() =>
  group(trials.value, trial => trial.participant),
)
const avgDuration = computed(() => mean(trials.value, trial => trial.duration))
const pValue = computed(() => props.testResult?.comparison?.p_value ?? null)
const summary = computed(() => [
  { title: 'Participants', value: participants.value.size },
  { title: 'Avg Completion Time', value: avgDuration.value },
  { title: 'P-Value', value: pValue.value },
])
const metrics = computed(() =>
  [
    { title: 'Completion time (s)', value: 'duration' },
    { title: 'Mouse distance (px)', value: 'mouse' },
    { title: 'Key presses', value: 'keys' },
  ].filter(({ value }) => trials.value.some(trial => trial[value] !== null)),
)
const comparisons = computed(() =>
  [
    { title: 'Condition', value: 'condition' },
    { title: 'Task', value: 'task' },
  ].filter(({ value }) => trials.value.some(trial => trial[value] !== null)),
)
const tasks = computed(() => [
  ...new Set(trials.value.map(trial => trial.task).filter(Boolean)),
])

watch(
  metrics,
  options => {
    for (const selection of [
      curveMetric,
      performanceMetric,
      xMetric,
      yMetric,
    ]) {
      if (!options.some(option => option.value === selection.value))
        selection.value =
          options[selection === yMetric && options.length > 1 ? 1 : 0]?.value ??
          null
    }
  },
  { immediate: true },
)

watch(
  comparisons,
  options => {
    if (!options.some(option => option.value === comparison.value))
      comparison.value = options[0]?.value ?? null
  },
  { immediate: true },
)

watch(tasks, options => {
  if (!options.includes(curveTask.value)) curveTask.value = null
})

const label = key => metrics.value.find(metric => metric.value === key)?.title
const chart = (type, points, xLabel, yLabel, title) => {
  if (!points.length || points.some(point => !Number.isFinite(point.y)))
    return null
  return {
    type,
    points,
    xLabel,
    yLabel,
    title,
    numericX: type !== 'bar',
    settings: { axes: true, legend: false },
  }
}
const curve = computed(() => {
  if (!curveMetric.value) return null
  const rows = curveTask.value
    ? trials.value.filter(trial => trial.task === curveTask.value)
    : trials.value
  const points = experimentAverages(rows, 'order', curveMetric.value).sort(
    (a, b) => a.x - b.x,
  )
  if (points.length < 2) return null
  return chart(
    'line',
    points,
    fileOrder.value ? 'Trial position in file' : 'Trial order',
    `Mean ${label(curveMetric.value).toLowerCase()}`,
    curveTask.value || 'All tasks',
  )
})

const performance = computed(() => {
  if (!comparison.value || !performanceMetric.value) return null
  const category = comparisons.value.find(
    item => item.value === comparison.value,
  ).title
  return chart(
    'bar',
    experimentAverages(trials.value, comparison.value, performanceMetric.value),
    category,
    `Mean ${label(performanceMetric.value).toLowerCase()}`,
    `Average by ${category.toLowerCase()}`,
  )
})
const participantPlot = computed(() => {
  if (!xMetric.value || !yMetric.value) return null
  const points = [...participants.value].flatMap(([participant, rows]) => {
    const x = mean(rows, row => row[xMetric.value])
    const y = mean(rows, row => row[yMetric.value])
    return Number.isFinite(x) && Number.isFinite(y)
      ? [{ x, y, label: participant }]
      : []
  })
  return chart(
    'scatter',
    points,
    `Mean ${label(xMetric.value).toLowerCase()}`,
    `Mean ${label(yMetric.value).toLowerCase()}`,
    'Participant averages',
  )
})
</script>

<template>
  <section class="mt-6" aria-labelledby="csv-experiment-overview">
    <h2 id="csv-experiment-overview" class="text-h5 mb-4">
      Experiment overview
    </h2>
    <v-expansion-panels v-model="configuration" multiple class="mb-4">
      <v-expansion-panel title="Experiment fields" value="fields">
        <v-expansion-panel-text>
          <p class="mb-3">
            Use one row per trial. Choose the participant column and any trial
            measurements you want to report.
          </p>
          <div class="field-grid">
            <v-select
              v-for="field in experimentFields"
              :key="field.key"
              v-model="mapping[field.key]"
              :label="field.title"
              :items="
                field.numeric
                  ? dataset.fields.filter(column => column.numeric)
                  : dataset.fields
              "
              item-value="index"
              clearable
              density="compact"
              hide-details
            />
            <v-select
              v-if="mapping.duration != null"
              v-model="unit"
              label="Completion time unit"
              :items="[
                { title: 'Seconds', value: 's' },
                { title: 'Milliseconds', value: 'ms' },
              ]"
              density="compact"
              hide-details
            />
          </div>
          <v-btn
            v-if="!active"
            class="mt-4"
            :disabled="mapping.participant == null"
            @click="active = true"
            >Show experiment overview</v-btn
          >
        </v-expansion-panel-text>
      </v-expansion-panel>
    </v-expansion-panels>
    <p v-if="!active" class="text-medium-emphasis">
      To report on experimental trials, open Experiment fields and select your
      columns.
    </p>
    <p v-else-if="!trials.length" class="text-medium-emphasis">
      Select a participant column with usable IDs.
    </p>
    <template v-else>
      <DashboardSummaryCard :local-metrics="summary" />
      <p class="text-body-2 text-medium-emphasis mt-2">
        {{ trials.length }} trial rows with participant IDs.
        <template v-if="pValue !== null">
          P-value from Stats Engine · {{ testResult.test }} ·
          {{ testResult.outcome }} by {{ testResult.grouping }} ({{
            testResult.comparisonLabels.join(' vs ')
          }}).
        </template>
        <template v-else>
          Use Stats Engine to choose and run a statistical test for a p-value.
        </template>
      </p>
      <v-row class="mt-4">
        <v-col cols="12" lg="6">
          <v-card class="pa-4 h-100">
            <h3 class="text-h6 mb-2">Learning Curve</h3>
            <div class="field-grid">
              <v-select
                v-model="curveMetric"
                :items="metrics"
                label="Metric"
                density="compact"
                hide-details
              />
              <v-select
                v-if="tasks.length > 1"
                v-model="curveTask"
                :items="tasks"
                label="Task (all by default)"
                clearable
                density="compact"
                hide-details
              />
            </div>
            <v-checkbox
              v-model="fileOrder"
              label="Use CSV row order within each participant"
              density="compact"
              hide-details
            />
            <StatsChartCanvas v-if="curve" :model="curve" :editable="false" />
            <p v-else class="text-medium-emphasis mt-4">
              The curve needs measurements at two or more trial positions. If
              the file has a trial-order column, select it under Experiment
              fields.
            </p>
          </v-card>
        </v-col>
        <v-col cols="12" lg="6">
          <v-card class="pa-4 h-100">
            <h3 class="text-h6 mb-2">Task Performance Comparison</h3>
            <div class="field-grid">
              <v-select
                v-model="performanceMetric"
                :items="metrics"
                label="Metric"
                density="compact"
                hide-details
              />
              <v-select
                v-model="comparison"
                :items="comparisons"
                label="Compare by"
                density="compact"
                hide-details
              />
            </div>
            <StatsChartCanvas
              v-if="performance"
              :model="performance"
              :editable="false"
            />
            <p v-else class="text-medium-emphasis mt-4">
              Choose a task or condition column with measurements for the
              selected metric.
            </p>
          </v-card>
        </v-col>
      </v-row>
      <v-card class="pa-4 mt-4">
        <h3 class="text-h6 mb-2">Participant comparison</h3>
        <div class="field-grid">
          <v-select
            v-model="xMetric"
            :items="metrics"
            label="X-axis metric"
            density="compact"
            hide-details
          />
          <v-select
            v-model="yMetric"
            :items="metrics"
            label="Y-axis metric"
            density="compact"
            hide-details
          />
        </div>
        <StatsChartCanvas
          v-if="participantPlot"
          :model="participantPlot"
          :editable="false"
        />
        <p v-else class="text-medium-emphasis mt-4">
          Choose metrics with values for at least one participant on both axes.
        </p>
      </v-card>
    </template>
  </section>
</template>

<style scoped>
.field-grid {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(min(100%, 12rem), 1fr));
  gap: 0.75rem;
}
</style>
