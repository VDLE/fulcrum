<script setup>
import DownloadMenu from './DownloadMenu.vue'
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { useTheme } from 'vuetify'
import {
  BarController,
  BarElement,
  CategoryScale,
  Chart,
  Legend,
  LinearScale,
  LineController,
  LineElement,
  PointElement,
  Tooltip,
} from 'chart.js'
import { chartAppearance, downloadChart } from '@/utility/chartAppearance'
import { chartColorInteraction } from '@/utility/chartMark'
import ChartMarkColorEditor from './ChartMarkColorEditor.vue'
import { paletteColor } from '@/utility/pointColors'
import ChartColorPicker from './ChartColorPicker.vue'
import ChartTypeSelect from './ChartTypeSelect.vue'

Chart.register(
  BarController,
  BarElement,
  CategoryScale,
  Legend,
  LinearScale,
  LineController,
  LineElement,
  PointElement,
  Tooltip,
)

const props = defineProps({
  title: { type: String, required: true },
  description: { type: String, required: true },
  labels: { type: Array, required: true },
  series: { type: Array, required: true },
  filename: { type: String, required: true },
  itemChart: Boolean,
})

const types = {
  bar: 'Bar chart',
  horizontal: 'Horizontal bar chart',
  line: 'Line chart',
}
const type = ref(
  props.itemChart || props.labels.length > 5 ? 'horizontal' : 'bar',
)
const horizontal = computed(() => type.value === 'horizontal')
const canvas = ref(null)
const colorEditor = ref(null)
const lineColor = ref(null)
const theme = useTheme()
const format = new Intl.NumberFormat(undefined, { maximumFractionDigits: 2 })
const colorEditing = ref(false)
const colors = ref(new Map())
const colorKeys = computed(() =>
  props.itemChart ? props.labels : props.series.map(group => group.label),
)
const canResetColors = computed(
  () => colors.value.size > 0 || lineColor.value !== null,
)
const columns = computed(() => [
  { key: 'label', title: props.itemChart ? 'Item' : 'Condition' },
  ...(props.itemChart ? ['Mean score'] : props.labels).map((title, index) => ({
    key: `score${index}`,
    title,
    sortable: false,
  })),
  ...(colorEditing.value
    ? [{ key: 'color', title: 'Color', sortable: false }]
    : []),
])
const rows = computed(() =>
  colorKeys.value.map((label, index) => {
    const scores = props.itemChart
      ? [props.series[0].scores[index]]
      : props.series[index].scores
    return {
      label,
      index,
      ...Object.fromEntries(
        scores.map((score, scoreIndex) => [
          `score${scoreIndex}`,
          describeScore(score),
        ]),
      ),
    }
  }),
)
let chart

function describeScore({ mean, count, margin }) {
  if (!count) return 'Unavailable'
  const value = `${format.format(mean)} (n = ${count})`
  if (margin == null) return value
  return `${value} · 95% CI ${format.format(mean - margin)} to ${format.format(mean + margin)}`
}

function swatch(index, dark) {
  return colors.value.get(colorKeys.value[index]) || paletteColor(index, dark)
}

function changeColor(label, color) {
  if (/^#[\da-f]{6}$/i.test(color)) colors.value.set(label, color)
}

function editMark({ datasetIndex, index, line }) {
  const dark = theme.global.current.value.dark
  if (props.itemChart && line) {
    colorEditor.value?.open(
      props.series[0].label,
      lineColor.value || chartAppearance(dark).text,
      color => {
        lineColor.value = color
      },
    )
    return
  }
  const colorIndex = props.itemChart ? index : datasetIndex
  const label = colorKeys.value[colorIndex]
  if (label === undefined) return
  colorEditor.value?.open(label, swatch(colorIndex, dark), color =>
    changeColor(label, color),
  )
}

function resetColors() {
  colors.value.clear()
  lineColor.value = null
}

function drawIntervals(chart) {
  const { ctx, data, scales } = chart
  const horizontal = chart.options.indexAxis === 'y'
  const scoreScale = horizontal ? scales.x : scales.y
  ctx.save()
  ctx.strokeStyle = scoreScale.options.ticks.color
  ctx.lineWidth = 2
  data.datasets.forEach((dataset, datasetIndex) => {
    const { data: bars, visible } = chart.getDatasetMeta(datasetIndex)
    if (!visible) return
    dataset.data.forEach(({ mean, margin }, index) => {
      if (margin == null) return
      const { x, y } = bars[index]
      const position = horizontal ? y : x
      const low = scoreScale.getPixelForValue(mean - margin)
      const high = scoreScale.getPixelForValue(mean + margin)
      const moveTo = (category, value) =>
        horizontal ? ctx.moveTo(value, category) : ctx.moveTo(category, value)
      const lineTo = (category, value) =>
        horizontal ? ctx.lineTo(value, category) : ctx.lineTo(category, value)
      ctx.beginPath()
      moveTo(position, low)
      lineTo(position, high)
      for (const value of [low, high]) {
        moveTo(position - 5, value)
        lineTo(position + 5, value)
      }
      ctx.stroke()
    })
  })
  ctx.restore()
}

function createChart(target, dark, responsive = true) {
  const appearance = chartAppearance(dark)
  const isHorizontal = horizontal.value
  const labels = props.labels.map(label =>
    props.itemChart ? label.split(' – ') : label.split(' '),
  )
  const categoryAxis = {
    ...appearance.axis,
    ticks: {
      ...appearance.axis.ticks,
      autoSkip: !isHorizontal && props.labels.length > 8,
      maxRotation: 0,
    },
  }
  const scoreAxis = {
    ...appearance.axis,
    suggestedMin: Math.min(
      -3,
      ...props.series.flatMap(group =>
        group.scores.map(score => score.mean - (score.margin ?? 0)),
      ),
    ),
    suggestedMax: Math.max(
      3,
      ...props.series.flatMap(group =>
        group.scores.map(score => score.mean + (score.margin ?? 0)),
      ),
    ),
    grid: {
      ...appearance.axis.grid,
      color: ({ tick }) =>
        tick.value === 0 ? appearance.text : appearance.axis.grid.color,
    },
    title: { display: true, text: 'Mean score', color: appearance.text },
  }

  return new Chart(target, {
    type: type.value === 'line' ? 'line' : 'bar',
    data: {
      labels,
      datasets: props.series.map(({ label, scores }, index) => ({
        label,
        data: scores.map((score, index) => ({
          ...score,
          category: labels[index],
        })),
        backgroundColor: props.itemChart
          ? colorKeys.value.map((_, index) => swatch(index, dark))
          : swatch(index, dark),
        borderColor: props.itemChart
          ? lineColor.value || appearance.text
          : swatch(index, dark),
        pointBackgroundColor: props.itemChart
          ? colorKeys.value.map((_, index) => swatch(index, dark))
          : swatch(index, dark),
        pointRadius: 5,
        maxBarThickness: 48,
        parsing: isHorizontal
          ? { xAxisKey: 'mean', yAxisKey: 'category' }
          : { xAxisKey: 'category', yAxisKey: 'mean' },
      })),
    },
    options: {
      indexAxis: isHorizontal ? 'y' : 'x',
      responsive,
      devicePixelRatio: responsive ? undefined : 1,
      animation: false,
      maintainAspectRatio: false,
      scales: isHorizontal
        ? { x: scoreAxis, y: categoryAxis }
        : { x: categoryAxis, y: scoreAxis },
      plugins: {
        legend: {
          display: props.series.length > 1,
          labels: { color: appearance.text },
        },
        tooltip: {
          callbacks: {
            title: ([{ dataIndex }]) => props.labels[dataIndex],
            label: ({ dataset, raw }) =>
              `${dataset.label}: ${format.format(raw.mean)} (n = ${raw.count})`,
            afterLabel: ({ raw }) =>
              raw.margin == null
                ? ''
                : `95% CI: ${format.format(raw.mean - raw.margin)} to ${format.format(raw.mean + raw.margin)}`,
          },
        },
      },
    },
    plugins: [
      appearance.backdrop,
      ...(responsive ? [chartColorInteraction(editMark)] : []),
      ...(props.itemChart
        ? []
        : [{ id: 'ueqIntervals', afterDatasetsDraw: drawIntervals }]),
    ],
  })
}

function render() {
  chart?.destroy()
  chart = createChart(canvas.value, theme.global.current.value.dark)
}

onMounted(render)
watch(
  [
    () => props.series,
    () => theme.global.current.value.dark,
    type,
    colors,
    lineColor,
  ],
  render,
  { deep: true },
)
onBeforeUnmount(() => chart?.destroy())

function download() {
  downloadChart(
    chart,
    createChart,
    theme.global.current.value.dark,
    props.filename,
  )
}
</script>

<template>
  <div class="mt-5">
    <div class="d-flex flex-wrap align-center ga-3 mb-2">
      <h4 class="text-subtitle-1 font-weight-medium mr-auto">{{ title }}</h4>
      <DownloadMenu
        label="Download chart"
        :items="[{ title: 'Chart image (PNG)', action: download }]"
      />
    </div>
    <p class="text-body-2 mb-2">
      {{ description }} Click a plotted bar, point, or line to edit its color.
    </p>
    <ChartTypeSelect v-model="type" :types="types" class="chart-type mb-2" />
    <div
      class="chart-frame"
      :style="{
        height: horizontal
          ? `${Math.max(19, labels.length * 3.25 + 3)}rem`
          : undefined,
      }"
    >
      <canvas
        ref="canvas"
        role="img"
        :aria-label="`${title}. Click a plotted mark to edit its color. Exact values and color controls follow in the chart data.`"
      />
    </div>
    <div class="d-flex flex-wrap align-center ga-2 my-2">
      <h5 class="text-subtitle-1 font-weight-medium mr-auto">Chart data</h5>
      <v-btn
        variant="outlined"
        prepend-icon="mdi-palette-outline"
        :aria-pressed="colorEditing"
        @click="colorEditing = !colorEditing"
      >
        {{ colorEditing ? 'Done editing colors' : 'Edit colors' }}
      </v-btn>
      <v-btn
        v-if="colorEditing && canResetColors"
        variant="text"
        @click="resetColors"
      >
        Reset colors
      </v-btn>
    </div>
    <v-data-table
      :headers="columns"
      :items="rows"
      item-value="label"
      :items-per-page="-1"
      density="compact"
      hide-default-footer
    >
      <template #[`item.color`]="{ item }">
        <ChartColorPicker
          :color="swatch(item.index, theme.global.current.value.dark)"
          :label="`Color for ${item.label}`"
          @change="changeColor(item.label, $event)"
        />
      </template>
    </v-data-table>
    <ChartMarkColorEditor ref="colorEditor" />
  </div>
</template>

<style scoped>
.chart-frame {
  position: relative;
  height: 19rem;
}

.chart-type {
  max-width: 18rem;
}
</style>
