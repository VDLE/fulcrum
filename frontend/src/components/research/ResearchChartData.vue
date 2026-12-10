<script setup>
import { computed } from 'vue'
import ResearchTable from './ResearchTable.vue'
const props = defineProps({ model: { type: Object, required: true } })
const points = computed(() =>
  props.model.series.flatMap(series =>
    series.points.map(point => ({
      ...point,
      series: series.label || 'All rows',
    })),
  ),
)
const columns = computed(() => {
  if (props.model.type === 'box')
    return [
      ['x', 'Group'],
      ['min', 'Minimum'],
      ['q1', 'First quartile'],
      ['median', 'Median'],
      ['q3', 'Third quartile'],
      ['max', 'Maximum'],
      ['count', 'Rows'],
    ]
  if (props.model.type === 'histogram')
    return [
      ['series', 'Group'],
      ['low', 'Lower edge'],
      ['high', 'Upper edge'],
      ['y', 'Frequency'],
    ]
  return [
    ['series', 'Series'],
    ['x', props.model.xLabel],
    ['y', props.model.yLabel],
    ['count', 'Rows'],
  ]
})
</script>

<template>
  <details>
    <summary>Chart values</summary>
    <ResearchTable
      :columns="columns"
      :rows="points"
      :caption="model.title"
      row-label="chart values"
      :page-size="25"
    />
  </details>
</template>
