<script setup>
import { computed, ref } from 'vue'
import { extent, scaleBand, scaleLinear } from 'd3'

const props = defineProps({ model: { type: Object, required: true } })
const svg = ref(null)
const width = 800
const left = 100
const right = 765
const top = 54
const bottom = 345
const number = new Intl.NumberFormat(undefined, { maximumSignificantDigits: 5 })
const shorten = (label, length) =>
  label.length > length ? label.slice(0, length - 1) + '…' : label

const plot = computed(() => {
  const { series, type, binEdges, settings } = props.model
  const box = type === 'box'
  const histogram = type === 'histogram'
  const bars = type === 'bar' || histogram
  const categorical = box || type === 'bar'
  const points = series.flatMap(item => item.points)
  const [minY, maxY] = extent(
    points.flatMap(point => (box ? [point.min, point.max] : [point.y])),
  )
  const xDomain = histogram
    ? [binEdges[0], binEdges.at(-1)]
    : extent(points, point => point.x)
  if (histogram && xDomain[0] === xDomain[1]) {
    const center = xDomain[0]
    const padding = Math.abs(center) * 0.01 || 0.5
    xDomain[0] = center - padding
    xDomain[1] = center + padding
  }
  const x = categorical
    ? scaleBand(
        points.map(point => point.x),
        [left, right],
      ).padding(0.25)
    : scaleLinear(xDomain, [left, right])
  const y = scaleLinear(
    bars
      ? [Math.min(0, minY), Math.max(maxY, 0) || (minY === 0 ? 1 : 0)]
      : [minY, maxY],
    [bottom, top],
  ).nice()
  const xTicks = categorical ? x.domain() : x.ticks(6)
  const categories = categorical ? x.bandwidth() / 2 : 0
  const hasLegend = settings.legend && series.length > 1
  return {
    x,
    y,
    xTicks,
    yTicks: y.ticks(5),
    categories,
    box,
    bars,
    histogram,
    categorical,
    hasLegend,
  }
})
const height = computed(() => (plot.value.hasLegend ? 500 : 430))
const xTick = value => plot.value.x(value) + plot.value.categories
const barWidth = point => {
  const { histogram, x } = plot.value
  if (!histogram) return x.bandwidth()
  if (point.low === point.high) return (right - left) * 0.5
  return Math.max(0, x(point.high) - x(point.low))
}
const barLeft = point => {
  const { histogram, x } = plot.value
  if (!histogram) return x(point.x)
  return x(point.low) - (point.low === point.high ? barWidth(point) / 2 : 0)
}
const boxHalfWidth = computed(() => Math.min(24, plot.value.categories))
defineExpose({ element: () => svg.value })
</script>

<template>
  <div
    class="plot-scroll"
    tabindex="0"
    role="region"
    aria-label="Chart preview"
  >
    <svg
      ref="svg"
      xmlns="http://www.w3.org/2000/svg"
      :viewBox="'0 0 ' + width + ' ' + height"
      :width="width"
      :height="height"
      role="img"
      aria-labelledby="research-plot-title research-plot-description"
      font-family="system-ui, sans-serif"
      font-size="12"
      fill="#172b40"
    >
      <title id="research-plot-title">{{ model.title }}</title>
      <desc id="research-plot-description">
        {{ model.yLabel }} by {{ model.xLabel }}. The plotted values are
        available in the table below.
      </desc>
      <rect :width="width" :height="height" fill="#ffffff" />
      <text
        :x="width / 2"
        y="30"
        text-anchor="middle"
        font-size="18"
        font-weight="600"
      >
        {{ shorten(model.title, 75) }}
      </text>
      <g v-for="tick in plot.yTicks" :key="tick">
        <line
          :x1="left"
          :x2="right"
          :y1="plot.y(tick)"
          :y2="plot.y(tick)"
          stroke="#dbe3eb"
        />
        <text :x="left - 10" :y="plot.y(tick) + 4" text-anchor="end">
          {{ number.format(tick) }}
        </text>
      </g>
      <path
        :d="`M${left} ${top}V${bottom}H${right}`"
        stroke="#52667a"
        fill="none"
      />
      <text
        v-for="(tick, index) in plot.xTicks"
        :key="tick"
        :x="xTick(tick)"
        :y="bottom + 18"
        text-anchor="middle"
        v-show="
          !plot.categorical || index % Math.ceil(plot.xTicks.length / 8) === 0
        "
      >
        {{
          plot.categorical
            ? shorten(tick, Math.max(10, Math.floor(90 / plot.xTicks.length)))
            : number.format(tick)
        }}
      </text>
      <text
        :x="(left + right) / 2"
        :y="bottom + 56"
        font-size="14"
        text-anchor="middle"
      >
        {{ shorten(model.xLabel, 80) }}
      </text>
      <text
        :transform="`translate(22 ${(top + bottom) / 2}) rotate(-90)`"
        font-size="14"
        text-anchor="middle"
      >
        {{ shorten(model.yLabel, 38) }}
      </text>

      <g
        v-for="series in model.series"
        :key="series.label"
        :fill="series.color"
        :stroke="series.color"
      >
        <polyline
          v-if="model.type === 'line'"
          :points="
            series.points
              .map(point => plot.x(point.x) + ',' + plot.y(point.y))
              .join(' ')
          "
          fill="none"
          stroke-width="2"
        />
        <template v-for="(point, index) in series.points" :key="index">
          <g v-if="plot.box" :transform="`translate(${xTick(point.x)} 0)`">
            <line :y1="plot.y(point.min)" :y2="plot.y(point.max)" />
            <line
              v-for="end in [point.min, point.max]"
              :key="end"
              :x1="-boxHalfWidth / 2"
              :x2="boxHalfWidth / 2"
              :y1="plot.y(end)"
              :y2="plot.y(end)"
            />
            <rect
              :x="-boxHalfWidth"
              :width="boxHalfWidth * 2"
              :y="plot.y(point.q3)"
              :height="plot.y(point.q1) - plot.y(point.q3)"
              fill="#fff"
            />
            <line
              :x1="-boxHalfWidth"
              :x2="boxHalfWidth"
              :y1="plot.y(point.median)"
              :y2="plot.y(point.median)"
              stroke-width="2"
            />
          </g>
          <rect
            v-else-if="plot.bars"
            :x="barLeft(point)"
            :width="barWidth(point)"
            :y="Math.min(plot.y(point.y), plot.y(0))"
            :height="Math.abs(plot.y(point.y) - plot.y(0))"
            :fill-opacity="plot.histogram && model.series.length > 1 ? 0.4 : 1"
          />
          <circle
            v-else
            :cx="plot.x(point.x)"
            :cy="plot.y(point.y)"
            :r="series.points.length > 1000 ? 1.6 : 3"
            fill-opacity="0.65"
            stroke="none"
          />
        </template>
      </g>

      <g v-if="plot.hasLegend">
        <g
          v-for="(series, index) in model.series"
          :key="series.label"
          :transform="`translate(${left + (index % 4) * 165} ${445 + Math.floor(index / 4) * 23})`"
        >
          <rect y="-9" width="11" height="11" :fill="series.color" />
          <text x="16">{{ shorten(series.label, 22) }}</text>
        </g>
      </g>
    </svg>
  </div>
</template>

<style scoped>
.plot-scroll {
  overflow-x: auto;
}
svg {
  display: block;
  width: 100%;
  min-width: 520px;
  height: auto;
  border-radius: 8px;
}
</style>
