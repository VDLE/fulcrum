<script setup>
import DownloadMenu from './DownloadMenu.vue'
import { onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { useTheme } from 'vuetify'
import ChartMarkColorEditor from './ChartMarkColorEditor.vue'
import { chartColorInteraction } from '@/utility/chartMark'
import { chartAppearance, downloadChart } from '@/utility/chartAppearance'
import {
  BarController,
  BarElement,
  CategoryScale,
  Chart,
  LinearScale,
  Tooltip,
} from 'chart.js'

Chart.register(BarController, BarElement, CategoryScale, LinearScale, Tooltip)

const props = defineProps({
  result: { type: Object, required: true },
})

const canvas = ref(null)
const colorEditor = ref(null)
const colors = new Map()
const theme = useTheme()
let chart

function groupColor(label, dark) {
  return colors.get(label) || (dark ? '#71b7ee' : '#23628c')
}

function editMark({ index }) {
  const label = props.result.labels[index]
  colorEditor.value?.open(
    label,
    groupColor(label, theme.global.current.value.dark),
    color => {
      colors.set(label, color)
      render()
    },
  )
}

function createChart(target, dark, responsive = true) {
  const appearance = chartAppearance(dark)
  const { labels, summaries, outcome, grouping } = props.result
  return new Chart(target, {
    type: 'bar',
    data: {
      labels,
      datasets: [
        {
          label: `Mean ${outcome}`,
          data: summaries.map(summary => summary.mean),
          backgroundColor: labels.map(label => groupColor(label, dark)),
        },
      ],
    },
    options: {
      responsive,
      devicePixelRatio: responsive ? undefined : 1,
      color: appearance.text,
      animation: false,
      maintainAspectRatio: false,
      scales: {
        x: {
          ...appearance.axis,
          title: { display: true, text: grouping, color: appearance.text },
        },
        y: {
          ...appearance.axis,
          beginAtZero: true,
          title: {
            display: true,
            text: `Mean ${outcome}`,
            color: appearance.text,
          },
        },
      },
      plugins: {
        tooltip: {
          callbacks: {
            afterLabel: ({ dataIndex }) => `Count: ${summaries[dataIndex].n}`,
          },
        },
      },
    },
    plugins: [
      appearance.backdrop,
      ...(responsive ? [chartColorInteraction(editMark)] : []),
    ],
  })
}

function render() {
  chart?.destroy()
  chart = createChart(canvas.value, theme.global.current.value.dark)
}

onMounted(render)
watch([() => props.result, () => theme.global.current.value.dark], render)
onBeforeUnmount(() => chart?.destroy())

function download() {
  downloadChart(
    chart,
    createChart,
    theme.global.current.value.dark,
    'fulcrum-group-means.png',
  )
}
</script>

<template>
  <v-card variant="outlined" class="pa-5 mt-5">
    <div class="d-flex flex-wrap align-center ga-3 mb-3">
      <h3 class="text-h6 mr-auto">Group means</h3>
      <DownloadMenu
        label="Download chart"
        :items="[{ title: 'Chart image (PNG)', action: download }]"
      />
    </div>
    <p class="text-body-2 mb-2">Click a bar to edit its color.</p>
    <div class="chart-frame">
      <canvas
        ref="canvas"
        role="img"
        :aria-label="`Mean ${result.outcome} by ${result.grouping}. Values are listed in the statistics table.`"
      />
    </div>
    <ChartMarkColorEditor ref="colorEditor" />
  </v-card>
</template>

<style scoped>
.chart-frame {
  height: 20rem;
}
</style>
