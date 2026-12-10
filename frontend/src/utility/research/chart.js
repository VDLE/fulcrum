import { extent, group as groupBy } from 'd3'
import { buildChart, chartTypes, numericCell } from '../statsChart.js'
import { prepareAnalysis } from './analysis.js'
import { makeDataset } from './dataset.js'

export { chartTypes }
export const palette = [
  '#2164a0',
  '#b34d20',
  '#247953',
  '#80449b',
  '#8a6307',
  '#a53460',
  '#286c78',
  '#555d6e',
]
export const chartDefaults = {
  type: '',
  x: null,
  title: '',
  xLabel: '',
  yLabel: '',
  color: palette[0],
  legend: true,
  comparison: false,
}

export function comparisonDataset(dataset, selection) {
  const input = prepareAnalysis(dataset, selection)
  const measurement = dataset.fields[selection.outcome].title
  const grouping =
    selection.test === 'paired' && selection.layout === 'wide'
      ? 'Measurement'
      : (dataset.fields[selection.group]?.title ?? 'Group')
  const name =
    measurement.trim() === grouping.trim()
      ? `${measurement} (value)`
      : measurement
  return makeDataset(
    dataset.name,
    [grouping, name],
    input.samples.flatMap((sample, index) =>
      sample.map(value => [input.labels[index], String(value)]),
    ),
  )
}

export function createResearchChart(dataset, selection, settings) {
  const { type, x, comparison } = settings
  if (!Object.hasOwn(chartTypes, type)) throw new Error('Choose a chart type.')
  const source = comparison ? comparisonDataset(dataset, selection) : dataset
  const y = comparison ? 1 : selection.outcome
  const group = comparison ? 0 : selection.group
  if (!source.fields[y]?.numeric)
    throw new Error('Choose a numeric measurement in Variables.')
  const numericX = type === 'scatter' || type === 'line'
  if (numericX && (!source.fields[x]?.numeric || x === y))
    throw new Error('Choose a different numeric horizontal variable.')
  if (group !== null && (group === y || (numericX && group === x)))
    throw new Error('Choose a separate grouping column in Variables.')

  const categorical = type === 'bar' || type === 'box'
  const usable = source.rows.filter(
    row =>
      numericCell(row[y]) !== null &&
      (!numericX || numericCell(row[x]) !== null) &&
      (group === null || row[group] !== ''),
  )
  if (!usable.length)
    throw new Error(
      'No observations have all the values required for this chart.',
    )
  const rowsBySeries =
    group !== null && !categorical
      ? groupBy(usable, row => row[group])
      : new Map([['', usable]])
  if (rowsBySeries.size > palette.length)
    throw new Error(
      'Choose a grouping column with at most eight groups, or clear the grouping selection.',
    )
  const yExtent = extent(usable, row => numericCell(row[y]))
  const xExtent = numericX ? extent(usable, row => numericCell(row[x])) : [0, 0]
  if (![yExtent, xExtent].every(([min, max]) => Number.isFinite(max - min)))
    throw new Error('The measurement range is too large to chart.')
  const bins = Math.min(30, Math.ceil(Math.sqrt(usable.length)))
  const options = {
    type,
    x: numericX ? x : categorical ? group : null,
    y,
    aggregation: 'mean',
    bins,
    domain: yExtent,
    title: '',
  }
  const models = [...rowsBySeries].map(([label, rows], index) => {
    const model = buildChart({ ...source, rows }, options)
    return {
      label,
      color: index === 0 ? settings.color : palette[index],
      model,
    }
  })
  const base = models[0].model
  if (categorical && base.points.length > 30)
    throw new Error('Choose a grouping column with at most 30 categories.')
  const xLabel = settings.xLabel.trim() || base.xLabel
  const yLabel = settings.yLabel.trim() || base.yLabel
  return {
    type,
    title: settings.title.trim() || base.title,
    xLabel,
    yLabel,
    series: models.map(({ label, color, model }) => ({
      label,
      color,
      points: model.points,
    })),
    excluded: source.rows.length - usable.length,
    settings,
    source,
    columns: { x: options.x, y, group },
    colors: models.map(({ color }) => color),
    binEdges:
      type === 'histogram'
        ? [base.points[0].low, ...base.points.map(point => point.high)]
        : [],
  }
}
