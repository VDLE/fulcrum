import { makeDataset, datasetRows, maxProjectBytes } from './dataset.js'
import { analysisDefaults, prepareAnalysis, tests } from './analysis.js'
import { chartDefaults, chartTypes, createResearchChart } from './chart.js'

const format = 'fulcrum-research-project'
const version = 1

export const summaryMeasures = {
  n: 'Sample size (N)',
  mean: 'Mean',
  median: 'Median',
  mode: 'Mode',
  std: 'Sample standard deviation',
  min: 'Minimum',
  max: 'Maximum',
}

export function resultRecord(dataset, selection, input, response) {
  const { comparison, summaries } = response
  const statistic =
    comparison === null
      ? null
      : selection.test === 'anova'
        ? {
            name: 'F',
            value: comparison.f_stat,
            degreesOfFreedom: [comparison.df_between, comparison.df_within],
            pValue: comparison.p_value,
          }
        : {
            name: 't',
            value: comparison.t_stat,
            degreesOfFreedom: [comparison.df],
            pValue: comparison.p_value,
          }
  return {
    dataset: dataset.name,
    selection: { ...selection },
    variables: Object.fromEntries(
      ['outcome', 'group', 'participant', 'secondOutcome'].map(key => [
        key,
        key === 'group' &&
        selection.test === 'paired' &&
        selection.layout === 'wide'
          ? null
          : (dataset.fields[selection[key]]?.title ?? null),
      ]),
    ),
    hypothesis: ['independent', 'welch', 'paired'].includes(selection.test)
      ? 'two-sided'
      : null,
    exclusions: {
      missing: input.missing,
      otherGroups: input.other,
      missingCondition: input.unassigned ?? 0,
      unit: selection.test === 'paired' ? 'pairs' : 'rows',
    },
    groups: summaries.map((summary, index) => ({
      label: input.labels[index],
      ...Object.fromEntries(
        Object.keys(summaryMeasures).map(key => [key, summary[key]]),
      ),
    })),
    statistic,
  }
}

export function writeProject(
  dataset,
  selection,
  chart,
  result,
  chartGenerated = false,
) {
  const [headers, ...rows] = datasetRows(dataset)
  const raw = JSON.stringify({
    format,
    version,
    dataset: { name: dataset.name, headers, rows, fields: dataset.fields },
    selection,
    chart,
    result,
    chartGenerated,
  })
  if (new Blob([raw]).size > maxProjectBytes)
    throw new Error(
      'This project exceeds 16 MB. Export the dataset and any results separately.',
    )
  return raw
}

const finite = value => value === null || Number.isFinite(value)

function validateResult(result, dataset, selection) {
  if (!result) return null
  const input = prepareAnalysis(dataset, selection)
  if (
    result.dataset !== dataset.name ||
    Object.keys(analysisDefaults).some(
      key => result.selection?.[key] !== selection[key],
    ) ||
    !Array.isArray(result.groups) ||
    result.groups.length !== input.labels.length ||
    result.groups.some(
      (sample, index) =>
        sample?.label !== input.labels[index] ||
        sample.n !== input.samples[index].length ||
        !Array.isArray(sample.mode) ||
        !sample.mode.every(Number.isFinite) ||
        !['mean', 'median', 'std', 'min', 'max'].every(key =>
          finite(sample[key]),
        ),
    )
  )
    throw new Error('Saved results do not match the project selection.')
  const statistic = result.statistic
  if (
    selection.test === 'descriptive'
      ? statistic !== null
      : !statistic ||
        statistic.name !== (selection.test === 'anova' ? 'F' : 't') ||
        !finite(statistic.value) ||
        !finite(statistic.pValue) ||
        (statistic.pValue !== null &&
          (statistic.pValue < 0 || statistic.pValue > 1)) ||
        !Array.isArray(statistic.degreesOfFreedom) ||
        statistic.degreesOfFreedom.length !==
          (selection.test === 'anova' ? 2 : 1) ||
        !statistic.degreesOfFreedom.every(finite)
  )
    throw new Error('The saved test result is invalid.')
  // Rebuild labels and exclusions from the saved dataset and selection.
  return resultRecord(dataset, selection, input, {
    summaries: result.groups,
    comparison:
      statistic &&
      (statistic.name === 'F'
        ? {
            f_stat: statistic.value,
            p_value: statistic.pValue,
            df_between: statistic.degreesOfFreedom[0],
            df_within: statistic.degreesOfFreedom[1],
          }
        : {
            t_stat: statistic.value,
            p_value: statistic.pValue,
            df: statistic.degreesOfFreedom[0],
          }),
  })
}

export function readProject(raw) {
  let saved
  try {
    saved = JSON.parse(raw)
  } catch {
    throw new Error('Choose a valid Fulcrum project JSON file.')
  }
  if (
    saved &&
    !Object.hasOwn(saved, 'format') &&
    Array.isArray(saved.fields) &&
    Array.isArray(saved.rows) &&
    saved.fields.every(field => ['text', 'number'].includes(field?.type))
  ) {
    const rows = saved.rows.map(row => {
      if (
        !Array.isArray(row) ||
        row.some(
          cell =>
            cell !== null && typeof cell !== 'string' && !Number.isFinite(cell),
        )
      )
        throw new Error('The older dataset contains an unsupported cell value.')
      return row.map(cell => String(cell ?? ''))
    })
    return {
      dataset: makeDataset(
        saved.name,
        saved.fields.map(field => field.name),
        rows,
      ),
    }
  }
  if (saved?.format !== format || saved.version !== version)
    throw new Error(
      'Choose a Fulcrum workspace project with schema version 1 or import a CSV dataset.',
    )
  const dataset = makeDataset(
    saved.dataset?.name,
    saved.dataset?.headers,
    saved.dataset?.rows,
  )
  const selection = { ...analysisDefaults }
  for (const key of Object.keys(selection))
    selection[key] = saved.selection?.[key]
  const chart = { ...chartDefaults }
  for (const key of Object.keys(chart)) chart[key] = saved.chart?.[key]
  const column = value =>
    value === null || (Number.isInteger(value) && !!dataset.fields[value])
  if (
    !['outcome', 'group', 'participant', 'secondOutcome'].every(key =>
      column(selection[key]),
    ) ||
    !column(chart.x) ||
    (selection.test !== '' && !Object.hasOwn(tests, selection.test)) ||
    (chart.type !== '' && !Object.hasOwn(chartTypes, chart.type)) ||
    !['long', 'wide'].includes(selection.layout) ||
    !['first', 'second'].every(key => typeof selection[key] === 'string') ||
    !['title', 'xLabel', 'yLabel'].every(
      key => typeof chart[key] === 'string' && chart[key].length <= 100,
    ) ||
    !/^#[0-9a-f]{6}$/i.test(chart.color) ||
    typeof chart.legend !== 'boolean' ||
    typeof chart.comparison !== 'boolean'
  )
    throw new Error(
      'The project contains an invalid variable or configuration.',
    )
  if (
    typeof saved.chartGenerated !== 'boolean' &&
    saved.chartGenerated !== undefined
  )
    throw new Error('The saved chart status is invalid.')
  const result = validateResult(saved.result, dataset, selection)
  const model = saved.chartGenerated
    ? createResearchChart(dataset, selection, chart)
    : null
  return { dataset, selection, chart, result, model }
}
