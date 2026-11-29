export function chartMarkAt(event, active, chart) {
  if (active.length) return active[0]

  // A line is also selectable between its data points.
  const { x, y } = event
  let closest
  let distance = 6
  for (const meta of chart.getSortedVisibleDatasetMetas()) {
    if (meta.type !== 'line') continue
    for (let index = 1; index < meta.data.length; index++) {
      const start = meta.data[index - 1]
      const end = meta.data[index]
      if (start.skip || end.skip) continue
      const dx = end.x - start.x
      const dy = end.y - start.y
      const length = dx * dx + dy * dy
      if (!length) continue
      const position = Math.min(
        1,
        Math.max(0, ((x - start.x) * dx + (y - start.y) * dy) / length),
      )
      const next = Math.hypot(
        x - start.x - position * dx,
        y - start.y - position * dy,
      )
      if (next < distance) {
        distance = next
        closest = {
          datasetIndex: meta.index,
          index: position < 0.5 ? index - 1 : index,
          line: true,
        }
      }
    }
  }
  return closest
}

export function chartColorInteraction(select) {
  let click
  return {
    id: 'chartMarkColor',
    afterInit(chart) {
      // Run in the native click handler so the browser grants picker activation.
      click = event => {
        const position = getRelativePosition(event, chart)
        if (!chart.isPointInArea(position)) return
        const active = chart.getElementsAtEventForMode(
          event,
          'nearest',
          { intersect: true },
          false,
        )
        const mark = chartMarkAt(position, active, chart)
        if (mark) select(mark)
      }
      chart.canvas.addEventListener('click', click)
    },
    afterEvent(chart, { event, inChartArea }) {
      chart.canvas.style.cursor =
        inChartArea && chartMarkAt(event, chart.getActiveElements(), chart)
          ? 'pointer'
          : ''
    },
    beforeDestroy(chart) {
      chart.canvas?.removeEventListener('click', click)
    },
  }
}
import { getRelativePosition } from 'chart.js/helpers'
