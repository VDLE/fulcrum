import Papa from 'papaparse'
import { numericCell } from '../statsChart.js'

export const maxRows = 50_000
export const maxCsvBytes = 5 * 1024 * 1024
export const maxProjectBytes = 16 * 1024 * 1024

export function makeDataset(name, headers, rows) {
  if (typeof name !== 'string' || !name.trim())
    throw new Error('Give the dataset a name.')
  if (
    !Array.isArray(headers) ||
    !headers.length ||
    headers.some(header => typeof header !== 'string' || !header.trim()) ||
    new Set(headers.map(header => header.trim())).size !== headers.length
  )
    throw new Error('Give every column a unique, nonblank header.')
  if (!Array.isArray(rows) || !rows.length || rows.length > maxRows)
    throw new Error('Include between 1 and 50,000 observations.')
  rows.forEach((row, index) => {
    if (
      !Array.isArray(row) ||
      row.length !== headers.length ||
      row.some(cell => typeof cell !== 'string' || cell.includes('\0'))
    )
      throw new Error(
        `Observation ${index + 1} must have one value per column. Use an empty cell for missing data.`,
      )
  })

  const fields = headers.map((title, index) => {
    let missing = 0
    let numericCount = 0
    for (const row of rows) {
      if (row[index] === '') missing++
      else if (numericCell(row[index]) !== null) numericCount++
    }
    const numeric = numericCount > 0 && numericCount + missing === rows.length
    return {
      title,
      index,
      numeric,
      missing,
      type: numeric ? 'Numeric' : numericCount ? 'Mixed' : 'Text',
    }
  })
  return { name, fields, rows }
}

export function readCsv(raw, name, delimiter = ',') {
  if (new Blob([raw]).size > maxCsvBytes)
    throw new Error('Choose a CSV file of 5 MB or less.')
  // A terminal line break ends the last record. Empty records elsewhere are kept.
  const { data, errors } = Papa.parse(raw.replace(/^\uFEFF/, ''), { delimiter })
  if (errors.length)
    throw new Error(
      'Check that quoted CSV fields have closing quotes and use doubled quotes inside them.',
    )
  if (/(?:\r\n|\r|\n)$/.test(raw)) data.pop()
  const [headers, ...rows] = data
  return makeDataset(name, headers, rows)
}

export function csvText(rows) {
  return Papa.unparse(rows, { newline: '\r\n', quotes: value => value === '' })
}

export function datasetRows(dataset) {
  return [dataset.fields.map(field => field.title), ...dataset.rows]
}

export function participantField(dataset) {
  return (
    dataset.fields.find(field =>
      /^(participant|subject)( (id|code|identifier))?$/i.test(
        field.title.trim().replace(/_/g, ' '),
      ),
    )?.index ?? null
  )
}
