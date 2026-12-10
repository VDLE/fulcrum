import { strToU8, zipSync } from 'fflate'
import pythonTemplate from './plot.py?raw'
import { csvText, datasetRows } from './dataset.js'
import { summaryMeasures } from './project.js'

export function resultCsv(record) {
  const {
    dataset,
    selection,
    variables,
    groups,
    statistic,
    hypothesis,
    exclusions,
  } = record
  const descriptors = [
    'dataset',
    'test',
    'measurement',
    'grouping',
    'participant_id_column',
    'second_measurement',
    'hypothesis',
    'missing',
    'other_groups',
    'missing_condition',
    'exclusion_unit',
  ]
  const values = [
    dataset,
    selection.test,
    variables.outcome,
    variables.group,
    variables.participant,
    variables.secondOutcome,
    hypothesis,
    exclusions.missing,
    exclusions.otherGroups,
    exclusions.missingCondition,
    exclusions.unit,
  ]
  return csvText([
    [
      ...descriptors,
      'group',
      ...Object.keys(summaryMeasures),
      'statistic',
      'statistic_value',
      'df',
      'df_within',
      'p_value',
    ],
    ...groups.map(group => [
      ...values,
      group.label,
      ...Object.keys(summaryMeasures).map(key =>
        key === 'mode' ? group.mode.join(' | ') : group[key],
      ),
      statistic?.name,
      statistic?.value,
      statistic?.degreesOfFreedom[0],
      statistic?.degreesOfFreedom[1],
      statistic?.pValue,
    ]),
  ])
}

export function chartScript(model) {
  const { type, title, xLabel, yLabel, columns, colors, binEdges } = model
  const config = {
    type,
    title,
    xLabel,
    yLabel,
    columns,
    colors,
    binEdges,
    legend: model.settings.legend,
    input: 'chart-data.csv',
  }
  // ASCII JSON escapes keep every user label inside the Python string literal.
  const asciiJson = JSON.stringify(config).replace(
    /[\u007f-\uffff]/g,
    character => '\\u' + character.charCodeAt(0).toString(16).padStart(4, '0'),
  )
  const payload = JSON.stringify(asciiJson)
  return pythonTemplate.replace('CONFIG_PLACEHOLDER', () => payload)
}

export function chartPackage(model, dataset) {
  const files = {
    'plot.py': strToU8(chartScript(model)),
    'chart-data.csv': strToU8(csvText(datasetRows(model.source))),
  }
  if (model.source !== dataset)
    files['dataset.csv'] = strToU8(csvText(datasetRows(dataset)))
  return zipSync(files)
}

export function downloadFile(name, data, mime) {
  const blob = data instanceof Blob ? data : new Blob([data], { type: mime })
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  link.download = name
  link.click()
  setTimeout(() => URL.revokeObjectURL(url), 10_000)
}

export async function chartImage(svg, format) {
  const content = new XMLSerializer().serializeToString(svg)
  const vector = new Blob([content], { type: 'image/svg+xml;charset=utf-8' })
  if (format === 'svg') return vector
  const url = URL.createObjectURL(vector)
  try {
    const image = new Image()
    image.src = url
    await image.decode()
    const canvas = document.createElement('canvas')
    canvas.width = image.naturalWidth * 2
    canvas.height = image.naturalHeight * 2
    canvas.getContext('2d').drawImage(image, 0, 0, canvas.width, canvas.height)
    return await new Promise((resolve, reject) =>
      canvas.toBlob(blob =>
        blob
          ? resolve(blob)
          : reject(new Error('The PNG could not be created. Try SVG instead.')),
      ),
    )
  } finally {
    URL.revokeObjectURL(url)
  }
}
