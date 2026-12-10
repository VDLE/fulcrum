import { numericCell } from '../statsChart.js'
import { participantField } from './dataset.js'

export const tests = {
  descriptive: 'Descriptive statistics',
  independent: 'Independent-samples t-test',
  welch: 'Welch’s independent-samples t-test',
  paired: 'Paired-samples t-test',
  anova: 'One-way ANOVA',
}

export const assumptions = {
  independent:
    'Use independent observations and approximately normal groups with similar variances.',
  welch:
    'Use independent observations and approximately normal groups. Group variances may differ.',
  paired:
    'Use one pair per participant. Differences between paired values should be approximately normal.',
  anova:
    'Use independent observations, approximately normal groups, and similar group variances.',
}

export const analysisDefaults = {
  test: '',
  outcome: null,
  group: null,
  participant: null,
  layout: 'long',
  first: '',
  second: '',
  secondOutcome: null,
}

export function groupValues(dataset, column) {
  if (column === null) return []
  return [...new Set(dataset.rows.map(row => row[column]).filter(Boolean))]
}

export function pairTable(dataset, selection) {
  const { outcome, group, participant, first, second } = selection
  if (
    participant === null ||
    group === null ||
    participant === group ||
    outcome === participant ||
    outcome === group ||
    !first ||
    !second ||
    first === second
  )
    throw new Error(
      'Choose a participant ID column, a condition column, and two different conditions.',
    )
  const participants = new Map()
  let other = 0
  let unassigned = 0
  for (const row of dataset.rows) {
    const condition = row[group]
    if (condition !== first && condition !== second) {
      if (condition === '') unassigned++
      else other++
      continue
    }
    const id = row[participant]
    if (!id.trim())
      throw new Error(
        'A selected condition has a row without a participant ID. Fill in the ID in a copy of the dataset.',
      )
    if (!participants.has(id)) participants.set(id, new Map())
    const observations = participants.get(id)
    if (observations.has(condition))
      throw new Error(
        `Participant “${id}” has multiple rows in “${condition}”. Use one observation per participant per condition.`,
      )
    observations.set(condition, row[outcome])
  }
  if (!participants.size)
    throw new Error('The selected conditions have no observations.')
  return {
    rows: [...participants].map(([id, observations]) => [
      id,
      observations.get(first) ?? '',
      observations.get(second) ?? '',
    ]),
    other,
    unassigned,
  }
}

export function wideRows(dataset, selection) {
  if (!dataset.fields[selection.outcome]?.numeric)
    throw new Error('Choose a numeric measurement to export.')
  const result = pairTable(dataset, selection)
  return [
    [
      'participant_id',
      ...[selection.first, selection.second].map(
        label => `${dataset.fields[selection.outcome].title} [${label}]`,
      ),
    ],
    ...result.rows,
  ]
}

function preparePairs(dataset, selection) {
  const { layout, outcome, secondOutcome, participant, first, second } =
    selection
  let rows,
    labels,
    other = 0,
    unassigned = 0
  if (layout === 'wide') {
    if (!dataset.fields[secondOutcome]?.numeric || secondOutcome === outcome)
      throw new Error(
        'Choose two different numeric measurements from the same observation row.',
      )
    const ids = new Set()
    rows = dataset.rows.map(row => {
      if (participant !== null) {
        const id = row[participant]
        if (
          participant === outcome ||
          participant === secondOutcome ||
          !id.trim() ||
          ids.has(id)
        )
          throw new Error(
            'Use a separate participant ID column with one unique, nonblank ID per row.',
          )
        ids.add(id)
      }
      return [row[outcome], row[secondOutcome]]
    })
    labels = [outcome, secondOutcome].map(
      column => dataset.fields[column].title,
    )
  } else {
    const table = pairTable(dataset, selection)
    rows = table.rows.map(row => row.slice(1))
    labels = [first, second]
    other = table.other
    unassigned = table.unassigned
  }
  const pairs = rows
    .map(row => row.map(numericCell))
    .filter(row => row.every(value => value !== null))
  const samples = labels.map((_, index) => pairs.map(pair => pair[index]))
  return {
    labels,
    samples,
    pairs,
    missing: rows.length - pairs.length,
    other,
    unassigned,
  }
}

export function prepareAnalysis(dataset, selection) {
  const { test, outcome, group, first, second, participant } = selection
  if (!Object.hasOwn(tests, test)) throw new Error('Choose an analysis.')
  if (!dataset.fields[outcome]?.numeric)
    throw new Error('Choose a numeric measurement.')
  const minimum = test === 'descriptive' ? 1 : 2
  let prepared
  if (test === 'paired') {
    prepared = preparePairs(dataset, selection)
  } else {
    if (test !== 'descriptive' && (group === null || group === outcome))
      throw new Error('Choose a separate grouping column.')
    if (group === outcome)
      throw new Error(
        'Choose a different grouping column from the measurement.',
      )
    const available =
      group === null
        ? [dataset.fields[outcome].title]
        : groupValues(dataset, group)
    const twoGroups = test === 'independent' || test === 'welch'
    const labels = twoGroups ? [first, second] : available
    if (
      twoGroups &&
      (first === second || !labels.every(label => available.includes(label)))
    )
      throw new Error('Choose two different groups to compare.')
    if (test === 'anova' && labels.length < 2)
      throw new Error('One-way ANOVA requires at least two groups.')
    if (!labels.length || labels.length > 500)
      throw new Error('Choose a grouping column with 1 to 500 groups.')
    const grouped = new Map(labels.map(label => [label, []]))
    let missing = 0
    let other = 0
    const ids = new Set()
    for (const row of dataset.rows) {
      const label = group === null ? labels[0] : row[group]
      const value = numericCell(row[outcome])
      if (label === '') missing++
      else if (!grouped.has(label)) other++
      else if (value === null) missing++
      else {
        if (test !== 'descriptive' && participant !== null) {
          const id = row[participant]
          if (
            participant === group ||
            participant === outcome ||
            !id.trim() ||
            ids.has(id)
          )
            throw new Error(
              'Independent tests require one observation per participant. Check the ID column or use a paired test for matched observations.',
            )
          ids.add(id)
        }
        grouped.get(label).push(value)
      }
    }
    prepared = { labels, samples: [...grouped.values()], missing, other }
  }
  if (prepared.samples.some(sample => sample.length < minimum))
    throw new Error(
      test === 'paired'
        ? 'At least two complete pairs are required. Check the selected measurements and participant IDs.'
        : `Use at least ${minimum} numeric ${minimum === 1 ? 'value' : 'values'} in each selected group.`,
    )
  if (
    prepared.samples.reduce((total, sample) => total + sample.length, 0) >
    50_000
  )
    throw new Error(
      'Choose groups with at most 50,000 measurement values in total.',
    )
  return prepared
}

export function initialSelection(dataset) {
  return { ...analysisDefaults, participant: participantField(dataset) }
}
