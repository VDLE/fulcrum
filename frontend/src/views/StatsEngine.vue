<script setup>
import {
  computed,
  defineAsyncComponent,
  nextTick,
  ref,
  shallowRef,
  watch,
} from 'vue'
import Papa from 'papaparse'
import { mean } from 'd3'
import { useRoute, useRouter } from 'vue-router'
import { auth } from '@/stores/auth'
import api from '@/axiosInstance'
import StudySelector from '@/components/analytics/StudySelector.vue'
import StatsChartBuilder from '@/components/analytics/StatsChartBuilder.vue'
import { numericCell } from '@/utility/statsChart'
import {
  chartPythonScript,
  statisticsPythonScript,
} from '@/utility/pythonExport'
import StatsSummaryChart from '@/components/analytics/StatsSummaryChart.vue'
import UeqAnalysis from '@/components/analytics/UeqAnalysis.vue'
import RatingQuestionnaireAnalysis from '@/components/analytics/RatingQuestionnaireAnalysis.vue'
import {
  readRatingQuestionnaire,
  surveyNames,
} from '@/utility/ratingQuestionnaires'
import {
  dimensionForItem,
  readQuestionnaire,
  responseCell,
  ueqItemHeaders,
} from '@/utility/ueq'

const StudyReports = defineAsyncComponent(
  () => import('@/components/analytics/StudyReports.vue'),
)
const CsvExperimentOverview = defineAsyncComponent(
  () => import('@/components/analytics/CsvExperimentOverview.vue'),
)

const props = defineProps({
  studyId: { type: [Number, String], default: null },
})

const MAX_ROWS = 50_000
const MAX_BYTES = 5 * 1024 * 1024
const sources = [
  ['manual', 'Manual entry', 'Enter a single numeric sample.'],
  ['csv', 'Upload CSV', 'Choose a file with column headers.'],
  ['paste', 'Paste a table', 'Paste CSV or spreadsheet cells with headers.'],
  [
    'study',
    'Use study data',
    'Analyze trials or survey responses from a Fulcrum study.',
  ],
]

const route = useRoute()
const router = useRouter()
const workspace = ref(route.query.engine === 'charts' ? 'charts' : 'stats')
const chartBuilder = ref(null)
const previewHeading = ref(null)
const analysisHeading = ref(null)
const dropActive = ref(false)
const source = ref('manual')
const studyKind = ref('trials')
const surveyKinds = ref([])
let studyRequest
let calculationRequest
const studyDataOptions = computed(() => [
  { title: 'Trial durations', value: 'trials' },
  ...surveyKinds.value.map(value => ({
    title: `${surveyNames[value]} responses`,
    value,
  })),
])
const values = ref('')
const pasted = ref('')
const draft = shallowRef(null)
const dataset = shallowRef(null)
function readQuestionnaireTable(table) {
  try {
    return {
      data: table
        ? (readRatingQuestionnaire(table) ?? readQuestionnaire(table))
        : null,
    }
  } catch (err) {
    return { error: err.message }
  }
}
const questionnaire = computed(() => readQuestionnaireTable(dataset.value))
const draftQuestionnaire = computed(() => readQuestionnaireTable(draft.value))
const ratingQuestionnaire = computed(() =>
  questionnaire.value.data?.format ? questionnaire.value.data : null,
)
const experimentTable = computed(() =>
  ['csv', 'paste'].includes(source.value) && !questionnaire.value.data
    ? dataset.value
    : null,
)
const canImport = computed(
  () =>
    draftQuestionnaire.value.data ||
    draft.value?.fields.some(field => field.numeric),
)
const outcome = ref(null)
const group = ref(null)
const test = ref(null)
const pairFirst = ref(null)
const pairSecond = ref(null)
const result = ref(null)
let statisticsInputs
const exportingStatistics = ref(false)
const error = ref('')
const exportError = ref('')
const exporting = ref(false)
const exportFormats = [
  ['csv', 'CSV'],
  ['parquet', 'Parquet'],
  ['json', 'JSON'],
]
const pending = ref(false)
const reading = ref(false)
const formatNumber = new Intl.NumberFormat(undefined, {
  maximumSignificantDigits: 8,
})
const measures = [
  ['n', 'Count'],
  ['mean', 'Mean'],
  ['median', 'Median'],
  ['mode', 'Mode'],
  ['min', 'Minimum'],
  ['max', 'Maximum'],
  ['range', 'Range'],
  ['variance', 'Sample variance'],
  ['std', 'Sample standard deviation'],
  ['q1', 'First quartile'],
  ['q3', 'Third quartile'],
  ['iqr', 'Interquartile range'],
]
const comparisonMeasures = [
  ['mean_difference', 'Mean difference (first − second)'],
  ['ci_low', '95% CI lower bound'],
  ['ci_high', '95% CI upper bound'],
  ['pairs', 'Complete participant pairs'],
  ['t_stat', 't statistic'],
  ['f_stat', 'F statistic'],
  ['df', 'Degrees of freedom'],
  ['df_between', 'Between-group df'],
  ['df_within', 'Within-group df'],
  ['p_value', 'p-value'],
]

const chartDataset = computed(() => {
  const ratings = ratingQuestionnaire.value
  if (ratings) {
    if (ratings.format === 'likert') return null
    // Chart one score per complete SUS response, instead of the raw 1–5 items.
    const rows = [...ratings.conditions].flatMap(([condition, group]) =>
      group.scores.flatMap(({ participant, score }) =>
        score === null ? [] : [[participant, condition, String(score)]],
      ),
    )
    if (!rows.length) return null
    return {
      name: dataset.value.name,
      fields: tableFields(['Participant', 'Condition', 'SUS score'], rows),
      rows,
    }
  }
  if (source.value !== 'manual') return dataset.value
  const cells = values.value.split(/[\s,]+/).filter(Boolean)
  if (
    cells.length > MAX_ROWS ||
    !cells.length ||
    cells.some(cell => numericCell(cell) === null)
  )
    return null
  return {
    name: 'Manual sample',
    fields: [{ title: 'Value', index: 0, numeric: true, type: 'Numeric' }],
    rows: cells.map(cell => [cell]),
  }
})

watch(
  () => route.query.engine,
  engine => {
    if (route.name === 'StatsEngine')
      workspace.value = engine === 'charts' ? 'charts' : 'stats'
  },
)

function setWorkspace(next) {
  if (route.name === 'StatsEngine') {
    const query = { ...route.query }
    if (next === 'charts') query.engine = 'charts'
    else delete query.engine
    return router.push({ name: 'StatsEngine', query })
  }
  workspace.value = next
}

async function showChart() {
  await setWorkspace('charts')
  await nextTick()
  chartBuilder.value?.useSelection(
    source.value === 'manual' ? 0 : outcome.value,
    group.value,
  )
}

async function showSusChart() {
  await setWorkspace('charts')
  await nextTick()
  chartBuilder.value?.useSelection(2, 1)
}

const numericFields = computed(
  () => dataset.value?.fields.filter(field => field.numeric) ?? [],
)
const groupingFields = computed(
  () =>
    dataset.value?.fields.filter(field => field.index !== outcome.value) ?? [],
)
const analysis = computed(() => {
  const samples = new Map()
  const participantGroups = new Map()
  let skipped = 0
  let repeatedParticipants = false
  const participants = new Set()
  if (!dataset.value || outcome.value === null)
    return { samples, skipped, repeatedParticipants, participantGroups }
  const participantIndex = dataset.value.fields.findIndex(field =>
    ['participant code', 'participant id'].includes(field.title.toLowerCase()),
  )
  for (const row of dataset.value.rows) {
    const value = numericCell(row[outcome.value])
    const label = group.value === null ? 'All rows' : row[group.value]
    if (value === null || !label) {
      skipped++
      continue
    }
    if (participantIndex !== -1) {
      const participant = row[participantIndex]
      if (!participant || participants.has(participant))
        repeatedParticipants = true
      participants.add(participant)
      if (
        participant &&
        group.value !== null &&
        group.value !== participantIndex
      ) {
        if (!participantGroups.has(label))
          participantGroups.set(label, new Map())
        const byParticipant = participantGroups.get(label)
        if (!byParticipant.has(participant)) byParticipant.set(participant, [])
        byParticipant.get(participant).push(value)
      }
    }
    if (!samples.has(label)) samples.set(label, [])
    samples.get(label).push(value)
  }
  return { samples, skipped, repeatedParticipants, participantGroups }
})
const pairGroups = computed(() => [...analysis.value.participantGroups.keys()])
const paired = computed(() => {
  const first = analysis.value.participantGroups.get(pairFirst.value)
  const second = analysis.value.participantGroups.get(pairSecond.value)
  if (!first || !second || first === second) return { pairs: [], unmatched: 0 }

  const pairs = [...first].flatMap(([participant, values]) => {
    const other = second.get(participant)
    return other ? [[mean(values), mean(other)]] : []
  })
  return { pairs, unmatched: first.size + second.size - 2 * pairs.length }
})
const tests = computed(() => {
  const options = []
  const samples = [...analysis.value.samples.values()]
  if (
    !analysis.value.repeatedParticipants &&
    samples.length >= 2 &&
    samples.every(sample => sample.length >= 2)
  ) {
    if (samples.length === 2)
      options.push({ title: 'Welch’s t-test (two-sided)', value: 'welch' })
    options.push({ title: 'One-way ANOVA', value: 'anova' })
  }
  if (pairGroups.value.length >= 2)
    options.push({ title: 'Paired t-test (two-sided)', value: 'paired' })
  return options
})

watch(test, choice => {
  if (choice === 'paired')
    [pairFirst.value, pairSecond.value] = pairGroups.value.slice(0, 2)
})

watch(pairFirst, first => {
  if (first === pairSecond.value)
    pairSecond.value = pairGroups.value.find(group => group !== first) ?? null
})

watch([outcome, group], () => {
  if (outcome.value === group.value) group.value = null
  test.value = null
})
watch([values, outcome, group, test, pairFirst, pairSecond], () => {
  calculationRequest?.abort()
  result.value = null
  error.value = ''
})
watch(pasted, () => {
  draft.value = null
  error.value = ''
})

function display(value) {
  if (Array.isArray(value))
    return value.length ? value.map(display).join(', ') : 'None'
  return value === null ? 'Unavailable' : formatNumber.format(value)
}

function reset() {
  calculationRequest?.abort()
  pending.value = false
  values.value = ''
  pasted.value = ''
  draft.value = null
  dataset.value = null
  outcome.value = null
  group.value = null
  test.value = null
  result.value = null
  error.value = ''
}

function studyPickerLocation(study) {
  const query = { ...route.query, source: 'study' }
  delete query.dataset
  if (study) query.study = String(study)
  else delete query.study
  return { name: 'StatsEngine', query }
}

function selectStudy(study) {
  return router.push(studyPickerLocation(study))
}

function changeStudyDataset(kind) {
  return router.replace({
    name: 'StatsEngine',
    query: { ...route.query, dataset: kind },
  })
}

function chooseSource(next) {
  if (next === source.value) return
  if (next === 'study') return router.push(studyPickerLocation())
  reset()
  source.value = next
  if (route.query.source === 'study' || props.studyId) {
    const query = { ...route.query }
    delete query.source
    delete query.study
    delete query.dataset
    return router.replace({ name: 'StatsEngine', query })
  }
}

function tableFields(headers, rows) {
  return headers.map((title, index) => {
    let numeric = 0
    let missing = 0
    for (const row of rows) {
      if (!row[index]) missing++
      else if (numericCell(row[index]) !== null) numeric++
    }
    const type =
      numeric === 0
        ? 'Text'
        : numeric + missing === rows.length
          ? 'Numeric'
          : 'Mixed'
    return { title, index, numeric: numeric > 0, type, missing }
  })
}

function prepare(name, headers, rows) {
  if (!rows.length)
    throw new Error('Include at least one data row below the headers.')
  if (rows.length > MAX_ROWS) throw new Error('Use at most 50,000 data rows.')
  draft.value = { name, fields: tableFields(headers, rows), rows }
}

function editResponse(condition, id, item, raw) {
  const table = dataset.value
  const model = questionnaire.value.data
  const { columns, participants, instrument } = model
  const [index, responseColumn] = responseCell(model, condition, id, item)
  const rows = [...table.rows]
  if (index === undefined) {
    if (raw === '') return
    const row = Array(table.fields.length).fill('')
    const fields = {
      participant_id: id,
      condition,
      item_number: String(item + 1),
      dimension: dimensionForItem(instrument, item),
      left_anchor: instrument.items[item][0],
      right_anchor: instrument.items[item][1],
      label: participants.get(id),
      questionnaire: instrument.name,
    }
    for (const [key, value] of Object.entries(fields)) {
      if (Object.hasOwn(columns, key)) row[columns[key]] = value
    }
    row[responseColumn] = raw
    rows.push(row)
  } else {
    rows[index] = [...rows[index]]
    rows[index][responseColumn] = raw
  }
  dataset.value = {
    ...table,
    rows,
    fields: tableFields(
      table.fields.map(field => field.title),
      rows,
    ),
  }
}

function previewTable(raw, name, delimiter) {
  draft.value = null
  error.value = ''
  try {
    if (new Blob([raw]).size > MAX_BYTES)
      throw new Error('Use a table no larger than 5 MB.')
    const parsed = Papa.parse(raw, {
      delimiter,
      delimitersToGuess: [',', '\t', ';'],
      skipEmptyLines: 'greedy',
    })
    const parseError = parsed.errors.find(
      item => item.code !== 'UndetectableDelimiter',
    )
    if (parseError) throw new Error(parseError.message)
    const [first, ...body] = parsed.data
    const headers = first?.map(cell => cell.trim()) ?? []
    if (
      !headers.length ||
      headers.some(header => !header) ||
      new Set(headers).size !== headers.length
    ) {
      throw new Error('Give each column a unique, nonblank header.')
    }
    const invalid = body.findIndex(row => row.length !== headers.length)
    if (invalid !== -1)
      throw new Error(
        `Data row ${invalid + 1} has a different number of columns than the header.`,
      )
    prepare(
      name,
      headers,
      body.map(row => row.map(cell => cell.trim())),
    )
  } catch (err) {
    error.value = err.message
  }
}

function previewFile(event) {
  const file = event.target.files[0]
  event.target.value = ''
  readCsv(file)
}

function dropFile(event) {
  dropActive.value = false
  if (reading.value) return
  if (event.dataTransfer.files.length !== 1) {
    draft.value = null
    error.value = 'Drop one CSV file at a time.'
    return
  }
  readCsv(event.dataTransfer.files[0])
}

async function readCsv(file) {
  if (!file || reading.value) return
  draft.value = null
  error.value = ''
  reading.value = true
  try {
    if (file.size > MAX_BYTES)
      throw new Error('Choose a CSV file no larger than 5 MB.')
    previewTable(await file.text(), file.name, ',')
  } catch (err) {
    error.value = err.message
  } finally {
    reading.value = false
  }
}

watch(draft, async data => {
  if (!data) return
  await nextTick()
  previewHeading.value?.focus()
})

async function loadStudyDataset(signal = studyRequest?.signal) {
  if (reading.value || !props.studyId || !signal || signal.aborted) return
  reset()
  reading.value = true
  try {
    const study = encodeURIComponent(props.studyId)
    if (studyKind.value !== 'trials') {
      const response = await fetch(
        `/api/studies/${study}/survey-export/${studyKind.value}`,
        { signal },
      )
      if (!response.ok) {
        const data = await response.json().catch(() => ({}))
        throw new Error(
          data.error || 'Study survey responses could not be loaded.',
        )
      }
      const csv = await response.text()
      if (signal.aborted) return
      const title = studyDataOptions.value.find(
        option => option.value === studyKind.value,
      ).title
      previewTable(csv, title, ',')
    } else {
      const response = await fetch(`/api/analytics/${study}/analysis-dataset`, {
        signal,
      })
      if (!response.headers.get('content-type')?.includes('application/json'))
        throw new Error('The study data service is unavailable. Try again.')
      const data = await response.json()
      if (signal.aborted) return
      if (!response.ok)
        throw new Error(data.error || 'Study data could not be loaded.')
      if (!data.rows.length)
        throw new Error(
          'This study has no trials from completed, valid sessions yet.',
        )
      prepare(
        data.name,
        data.headers,
        data.rows.map(row => row.map(cell => String(cell ?? '').trim())),
      )
    }
  } catch (err) {
    if (!signal.aborted) error.value = err.message
  } finally {
    if (!signal.aborted) reading.value = false
  }
}

watch(
  [() => props.studyId, () => route.query.source, () => route.query.dataset],
  async ([id, requestedSource, requestedDataset], _, onCleanup) => {
    studyRequest = new AbortController()
    const { signal } = studyRequest
    const request = studyRequest
    onCleanup(() => request.abort())
    reading.value = false
    if (!id && requestedSource !== 'study') {
      if (source.value === 'study') {
        reset()
        source.value = 'manual'
      }
      return
    }

    reset()
    source.value = 'study'
    const requestedKind =
      requestedDataset === 'trials' ||
      Object.hasOwn(surveyNames, requestedDataset)
        ? requestedDataset
        : null
    surveyKinds.value =
      requestedKind && requestedKind !== 'trials' ? [requestedKind] : []
    studyKind.value = requestedKind ?? 'trials'
    if (!id) return

    reading.value = true
    try {
      const { data } = await api.post(
        '/load_study',
        { studyID: id },
        { signal },
      )
      if (signal.aborted) return
      surveyKinds.value = [
        ...new Set([
          ...surveyKinds.value,
          ...(data.studyFlow || [])
            .filter(
              block =>
                block.kind === 'survey' &&
                Object.hasOwn(surveyNames, block.format),
            )
            .map(block => block.format),
        ]),
      ]
      studyKind.value = requestedKind ?? surveyKinds.value[0] ?? 'trials'
    } catch {
      // The dataset endpoint can report permission and loading errors directly.
    } finally {
      if (!signal.aborted) reading.value = false
    }
    await loadStudyDataset(signal)
  },
  { immediate: true },
)

async function importTable() {
  dataset.value = draft.value
  draft.value = null
  outcome.value =
    numericFields.value.find(field => field.type === 'Numeric')?.index ??
    numericFields.value[0]?.index ??
    null
  const condition = dataset.value.fields.findIndex(
    field => field.title === 'Condition',
  )
  group.value =
    source.value === 'study' &&
    condition >= 0 &&
    dataset.value.rows.some(row => row[condition])
      ? condition
      : null
  test.value = null
  result.value = null
  await nextTick()
  if (workspace.value === 'charts') chartBuilder.value?.focusConfiguration()
  else analysisHeading.value?.focus()
}

function submitManual(event) {
  if (/^dr\.?\s+meowra$/i.test(values.value.trim())) {
    event.preventDefault()
    const { href } = router.resolve({ name: 'DrMeowra' })
    window.open(href, '_blank', 'noopener')
    return
  }

  if (event.type === 'submit' && workspace.value === 'stats') calculate()
}

async function calculate() {
  if (pending.value) return
  result.value = null
  error.value = ''
  const manual = source.value === 'manual'
  const { samples, skipped } = analysis.value
  if (!manual && (samples.size === 0 || samples.size > 500)) {
    error.value =
      'Choose fields that yield between 1 and 500 groups with usable values.'
    return
  }
  if (test.value === 'paired' && paired.value.pairs.length < 2) {
    error.value = 'Choose conditions with at least two participants in both.'
    return
  }
  const payload = manual
    ? { values: values.value }
    : {
        samples: [...samples.values()],
        test: test.value,
        ...(test.value === 'paired' ? { pairs: paired.value.pairs } : {}),
      }
  // Keep the metadata and prepared inputs from the same calculation so an
  // exported script can reproduce the displayed result independently.
  const metadata = {
    name: manual ? 'Manual sample' : dataset.value.name,
    outcome: manual ? 'Value' : dataset.value.fields[outcome.value].title,
    grouping:
      group.value === null ? '' : dataset.value.fields[group.value].title,
    labels: manual ? ['All values'] : [...samples.keys()],
    comparisonLabels:
      test.value === 'paired'
        ? [pairFirst.value, pairSecond.value]
        : [...samples.keys()],
    test: tests.value.find(option => option.value === test.value)?.title,
    skipped: manual ? 0 : skipped,
  }
  const request = new AbortController()
  calculationRequest = request
  const { signal } = request
  pending.value = true
  try {
    const response = await fetch('/api/stats/describe', {
      signal,
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    })
    if (!response.headers.get('content-type')?.includes('application/json')) {
      throw new Error('The stats service is unavailable. Try again.')
    }
    const data = await response.json()
    if (signal.aborted) return
    if (!response.ok)
      throw new Error(
        data.error || 'The stats service could not calculate results.',
      )
    statisticsInputs = { inputs: payload, metadata }
    result.value = {
      ...metadata,
      summaries: manual ? [data] : data.summaries,
      comparison: data.comparison,
    }
  } catch (err) {
    if (!signal.aborted) error.value = err.message
  } finally {
    if (calculationRequest === request) {
      calculationRequest = undefined
      pending.value = false
    }
  }
}

function downloadCsv(name, rows) {
  downloadBlob(
    name,
    new Blob(
      [
        Papa.unparse(rows, {
          escapeFormulae: true,
        }),
      ],
      { type: 'text/csv;charset=utf-8' },
    ),
  )
}

function downloadBlob(name, blob) {
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  link.download = name
  link.click()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}

function downloadPython(name, script) {
  downloadBlob(
    name,
    new Blob([script], { type: 'text/x-python;charset=utf-8' }),
  )
}

function exportChartPython(model) {
  downloadPython('fulcrum-chart.py', chartPythonScript(model))
}

async function exportStatisticsPython() {
  if (exportingStatistics.value) return
  const analysis = statisticsInputs
  exportError.value = ''
  exportingStatistics.value = true
  try {
    const response = await fetch('/api/stats/python-methods')
    if (
      !response.ok ||
      !response.headers.get('content-type')?.includes('text/x-python')
    )
      throw new Error('The Python export service is unavailable.')
    downloadPython(
      'fulcrum-statistics.py',
      statisticsPythonScript(analysis, await response.text()),
    )
  } catch (err) {
    exportError.value = err.message
  } finally {
    exportingStatistics.value = false
  }
}

function downloadJson(name, data) {
  downloadBlob(
    name,
    new Blob([JSON.stringify(data, null, 2)], {
      type: 'application/json;charset=utf-8',
    }),
  )
}

async function downloadParquet(name, fields, rows) {
  exporting.value = true
  try {
    // The browser sends the current table with its types. Flask uses Polars to
    // encode the file in memory and returns the bytes for a browser download.
    const response = await fetch('/api/stats/export/parquet', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ fields, rows }),
    })
    if (!response.ok) {
      const details = await response.json().catch(() => null)
      throw new Error(details?.error || 'Parquet export failed. Try again.')
    }
    if (
      !response.headers
        .get('content-type')
        ?.includes('application/vnd.apache.parquet')
    )
      throw new Error('The Parquet export service is unavailable.')
    downloadBlob(name, await response.blob())
  } catch (err) {
    exportError.value = err.message
  } finally {
    exporting.value = false
  }
}

function exportData(table = dataset.value, format = 'csv') {
  exportError.value = ''
  const name =
    source.value === 'study'
      ? `fulcrum-study-${props.studyId}-${studyKind.value === 'trials' ? 'analysis' : studyKind.value}.${format}`
      : `fulcrum-dataset.${format}`
  if (format === 'csv') {
    downloadCsv(name, [table.fields.map(field => field.title), ...table.rows])
    return
  }

  // Reuse the importer's column types. Mixed columns keep their original
  // strings, and empty cells become nulls in the typed exports.
  const fields = table.fields.map(field => ({
    name: field.title,
    type: field.type === 'Numeric' ? 'number' : 'text',
  }))
  const rows = table.rows.map(row =>
    row.map((cell, index) =>
      fields[index].type === 'number' ? numericCell(cell) : cell || null,
    ),
  )
  if (format === 'json') downloadJson(name, { name: table.name, fields, rows })
  else return downloadParquet(name, fields, rows)
}

function downloadUeqTemplate() {
  downloadCsv('fulcrum-ueq-template.csv', [
    ['participant_id', 'condition', ...ueqItemHeaders],
  ])
}

function exportStats(format = 'csv') {
  exportError.value = ''
  const filename = `fulcrum-statistics.${format}`
  // JSON keeps the full result object, including group labels and modes.
  if (format === 'json') {
    downloadJson(filename, result.value)
    return
  }
  const {
    name,
    outcome,
    grouping,
    skipped,
    labels,
    summaries,
    comparison,
    comparisonLabels,
    test,
  } = result.value
  const columns = comparisonMeasures.filter(
    ([key]) => comparison && key in comparison,
  )
  const metadata = ['Dataset', 'Outcome', 'Group field', 'Excluded rows']
  const headers = [
    ...metadata,
    'Group',
    ...measures.map(([, label]) => label),
    'Test',
    ...columns.map(([, label]) => label),
  ]
  // CSV and Parquet share a flat layout with one row per group and an
  // optional comparison row. Parquet stores modes as lists and blanks as nulls.
  const rows = [
    ...summaries.map((summary, index) => [
      name,
      outcome,
      grouping,
      skipped,
      labels[index],
      ...measures.map(([key]) => summary[key]),
      null,
      ...columns.map(() => null),
    ]),
  ]
  if (comparison)
    rows.push([
      name,
      outcome,
      grouping,
      skipped,
      comparisonLabels.join(' vs '),
      ...measures.map(() => null),
      test,
      ...columns.map(([key]) => comparison[key]),
    ])
  if (format === 'csv') {
    downloadCsv(filename, [
      headers,
      ...rows.map(row =>
        row.map(cell => (Array.isArray(cell) ? cell.join(', ') : cell)),
      ),
    ])
    return
  }
  const types = [
    'text',
    'text',
    'text',
    'count',
    'text',
    ...measures.map(
      ([key]) => ({ n: 'count', mode: 'numbers' })[key] ?? 'number',
    ),
    'text',
    ...columns.map(([key]) => (key === 'pairs' ? 'count' : 'number')),
  ]
  return downloadParquet(
    filename,
    headers.map((name, index) => ({
      name,
      type: types[index],
    })),
    rows,
  )
}
</script>

<template>
  <v-container class="stats-page py-8">
    <header class="mb-6">
      <h1 class="text-h4 mb-2">
        {{ workspace === 'charts' ? 'Chart Display Engine' : 'Stats Engine' }}
      </h1>
      <p class="text-medium-emphasis">
        {{
          workspace === 'charts'
            ? 'Plot a dataset by choosing the fields to show on each axis.'
            : 'Summarize a numeric sample or compare groups in a dataset.'
        }}
      </p>
    </header>

    <div
      class="d-flex flex-wrap ga-2 mb-5"
      role="group"
      aria-label="Analysis workspace"
    >
      <v-btn
        :variant="workspace === 'stats' ? 'tonal' : 'outlined'"
        :aria-pressed="workspace === 'stats'"
        @click="setWorkspace('stats')"
      >
        Stats Engine
      </v-btn>
      <v-btn
        :variant="workspace === 'charts' ? 'tonal' : 'outlined'"
        :aria-pressed="workspace === 'charts'"
        @click="setWorkspace('charts')"
      >
        Chart Display Engine
      </v-btn>
    </div>

    <section aria-labelledby="stats-source">
      <h2 id="stats-source" class="text-h6 mb-3">Data source</h2>
      <div class="source-grid mb-5">
        <v-btn
          v-for="[key, label, description] in sources"
          :key="key"
          :variant="source === key ? 'tonal' : 'outlined'"
          :color="source === key ? 'primary' : undefined"
          :aria-pressed="source === key"
          :disabled="pending || reading"
          class="source-button"
          @click="chooseSource(key)"
        >
          <strong>{{ label }}</strong>
          <span>{{ description }}</span>
        </v-btn>
      </div>
    </section>

    <v-alert v-if="exportError" type="error" variant="tonal" class="mb-4">
      {{ exportError }}
    </v-alert>

    <v-card variant="outlined" class="pa-5">
      <form v-if="source === 'manual'" @submit.prevent="submitManual">
        <v-textarea
          v-model="values"
          @keydown.enter.exact="submitManual"
          label="Numbers"
          hint="Separate numbers with commas, spaces, or new lines."
          maxlength="100000"
          persistent-hint
          :readonly="pending"
          variant="outlined"
          rows="4"
        />
        <div class="d-flex flex-wrap ga-2 mt-4">
          <template v-if="workspace === 'stats'">
            <v-btn color="primary" type="submit" :loading="pending"
              >Calculate</v-btn
            >
            <v-btn
              variant="outlined"
              prepend-icon="mdi-chart-bar"
              :disabled="pending || !chartDataset"
              @click="showChart"
            >
              Generate chart
            </v-btn>
          </template>
          <v-btn variant="text" :disabled="pending" @click="reset">Reset</v-btn>
        </div>
      </form>
      <div v-else-if="source === 'study'">
        <StudySelector
          v-if="auth.isAuthenticated"
          :study-id="studyId"
          :disabled="pending"
          @study-selected="selectStudy"
        />
        <v-btn v-else :to="{ name: 'UserLogin' }" variant="outlined">
          Sign in to use study data
        </v-btn>
        <v-select
          v-if="studyId && surveyKinds.length"
          class="mt-3"
          :model-value="studyKind"
          :items="studyDataOptions"
          :disabled="reading || pending"
          label="Study dataset"
          variant="outlined"
          density="compact"
          hide-details
          @update:model-value="changeStudyDataset"
        />
        <p v-if="reading" class="mt-3" role="status">Loading study data…</p>
        <v-btn
          v-else-if="studyId && !dataset && !draft"
          class="mt-3"
          variant="outlined"
          @click="loadStudyDataset()"
        >
          {{ error ? 'Retry loading dataset' : 'Preview dataset' }}
        </v-btn>
      </div>
      <div v-else-if="source === 'csv' && !dataset">
        <div
          class="csv-drop"
          :class="{ 'csv-drop--active': dropActive }"
          @dragover.prevent="dropActive = !reading"
          @dragleave="dropActive = false"
          @drop.prevent="dropFile"
        >
          <label class="d-block font-weight-medium mb-2" for="stats-file">
            Drop a CSV here or choose a file
          </label>
          <input
            id="stats-file"
            type="file"
            accept=".csv,text/csv"
            aria-describedby="stats-file-help"
            :disabled="reading"
            @change="previewFile"
          />
          <p id="stats-file-help" class="text-body-2 text-medium-emphasis mt-2">
            Use a comma-separated file with headers in the first row. Maximum 5
            MB.
          </p>
        </div>
        <p v-if="reading" role="status" class="mt-2">Reading file…</p>
        <div class="d-flex flex-wrap align-center ga-3 mt-4">
          <v-btn variant="outlined" @click="downloadUeqTemplate">
            Download UEQ CSV template
          </v-btn>
          <p class="text-body-2 text-medium-emphasis">
            Add one row per participant and condition. Reuse participant IDs
            across conditions for paired comparisons.
          </p>
        </div>
      </div>
      <form
        v-else-if="source === 'paste' && !dataset"
        @submit.prevent="previewTable(pasted, 'Pasted table', '')"
      >
        <v-textarea
          v-model="pasted"
          label="Table with column headers"
          variant="outlined"
          rows="5"
        />
        <v-btn color="primary" type="submit" :disabled="!pasted.trim()"
          >Preview table</v-btn
        >
      </form>
      <div
        v-if="dataset"
        class="d-flex flex-wrap align-center ga-3"
        :class="{ 'mt-3': source === 'study' }"
      >
        <div class="mr-auto">
          <h2 class="text-h6">{{ dataset.name }}</h2>
          <p class="text-medium-emphasis">
            {{ dataset.rows.length }} rows · {{ dataset.fields.length }} columns
          </p>
        </div>
        <v-menu v-if="experimentTable">
          <template #activator="{ props: menuProps }">
            <v-btn v-bind="menuProps" variant="outlined" :loading="exporting">
              Download experiment data
            </v-btn>
          </template>
          <v-list>
            <v-list-item
              v-for="[format, label] in exportFormats"
              :key="format"
              :title="label"
              @click="exportData(dataset, format)"
            />
          </v-list>
        </v-menu>
        <v-btn v-else variant="outlined" @click="exportData()">
          {{
            source === 'study' ? 'Download analysis CSV' : 'Download data CSV'
          }}
        </v-btn>
        <v-btn
          v-if="experimentTable && workspace === 'charts'"
          variant="text"
          href="#csv-experiment-overview"
        >
          Experiment overview
        </v-btn>
        <v-btn
          v-if="source !== 'study'"
          variant="text"
          :disabled="pending"
          @click="reset"
          >Replace dataset</v-btn
        >
      </div>
    </v-card>

    <v-alert
      v-if="error"
      type="error"
      variant="tonal"
      class="mt-5"
      role="alert"
      >{{ error }}</v-alert
    >

    <v-card v-if="draft" variant="outlined" class="pa-5 mt-5">
      <h2 ref="previewHeading" tabindex="-1" class="text-h6">
        Preview {{ draft.name }}
      </h2>
      <p class="text-medium-emphasis mb-3">
        Showing up to 5 of {{ draft.rows.length }} rows.
      </p>
      <p v-if="draftQuestionnaire.data" class="mb-3">
        {{ draftQuestionnaire.data.instrument.name }} detected ·
        {{ draftQuestionnaire.data.participants.size }} participants ·
        {{ draftQuestionnaire.data.conditions.size }} conditions
      </p>
      <v-table density="compact">
        <thead>
          <tr>
            <th v-for="field in draft.fields" :key="field.index" scope="col">
              {{ field.title }}
              <div class="text-caption">
                {{ field.type }} · {{ field.missing }} blank
              </div>
            </th>
          </tr>
        </thead>
        <tbody>
          <tr v-for="(row, index) in draft.rows.slice(0, 5)" :key="index">
            <td v-for="(cell, col) in row" :key="col">{{ cell || '—' }}</td>
          </tr>
        </tbody>
      </v-table>
      <v-alert v-if="!canImport" type="warning" variant="tonal" class="mt-3">
        Add a column with numeric values before importing.
      </v-alert>
      <v-btn
        class="mt-4"
        color="primary"
        :disabled="reading || !canImport"
        @click="importTable"
      >
        Import dataset
      </v-btn>
      <v-btn
        v-if="source === 'study'"
        class="mt-4 ml-2"
        variant="outlined"
        @click="exportData(draft)"
      >
        Download analysis CSV
      </v-btn>
      <v-btn class="mt-4 ml-2" variant="text" @click="draft = null"
        >Cancel preview</v-btn
      >
    </v-card>

    <StatsChartBuilder
      v-if="chartDataset"
      v-show="workspace === 'charts'"
      ref="chartBuilder"
      :dataset="chartDataset"
      :outcome="ratingQuestionnaire ? 2 : outcome"
      :group="ratingQuestionnaire ? 1 : group"
      @download-csv="downloadCsv"
      @download-python="exportChartPython"
    />
    <p
      v-else-if="workspace === 'charts' && source === 'manual'"
      class="text-medium-emphasis mt-4"
    >
      Enter a sample of finite numbers to configure a chart.
    </p>

    <v-card
      v-if="workspace === 'charts' && ratingQuestionnaire?.format === 'likert'"
      variant="outlined"
      class="pa-5 mt-5"
    >
      <RatingQuestionnaireAnalysis
        :questionnaire="ratingQuestionnaire"
        charts
      />
    </v-card>
    <v-alert
      v-if="
        workspace === 'charts' &&
        ratingQuestionnaire?.format === 'sus' &&
        !chartDataset
      "
      type="info"
      variant="tonal"
      class="mt-5"
    >
      At least one complete SUS response is required to chart scores.
    </v-alert>
    <v-alert
      v-if="workspace === 'stats' && questionnaire.error"
      type="warning"
      variant="tonal"
      class="mt-5"
    >
      Questionnaire review is unavailable. {{ questionnaire.error }}
    </v-alert>
    <v-card
      v-if="questionnaire.data"
      v-show="workspace === 'stats'"
      variant="outlined"
      class="pa-5 mt-5"
    >
      <h2 ref="analysisHeading" tabindex="-1" class="text-h6 mb-3">
        {{ questionnaire.data.instrument.name }} responses
      </h2>
      <v-btn
        v-if="ratingQuestionnaire?.format === 'sus' && chartDataset"
        variant="outlined"
        class="mb-3"
        @click="showSusChart"
      >
        Visualize SUS scores
      </v-btn>
      <RatingQuestionnaireAnalysis
        v-if="ratingQuestionnaire"
        :questionnaire="ratingQuestionnaire"
      />
      <UeqAnalysis
        v-else
        :dataset="dataset"
        :questionnaire="questionnaire.data"
        @edit="editResponse"
      />
    </v-card>

    <v-card
      v-if="dataset && workspace === 'stats' && !questionnaire.data"
      variant="outlined"
      class="pa-5 mt-5"
    >
      <h2 ref="analysisHeading" tabindex="-1" class="text-h6 mb-3">
        Analysis settings
      </h2>
      <form @submit.prevent="calculate">
        <div class="settings-grid">
          <label class="settings-field">
            Numeric outcome
            <select id="stats-outcome" v-model="outcome" :disabled="pending">
              <option
                v-for="field in numericFields"
                :key="field.index"
                :value="field.index"
              >
                {{ field.title }}
              </option>
            </select>
          </label>
          <label class="settings-field">
            Group by (optional)
            <select id="stats-group" v-model="group" :disabled="pending">
              <option :value="null">No grouping</option>
              <option
                v-for="field in groupingFields"
                :key="field.index"
                :value="field.index"
              >
                {{ field.title }}
              </option>
            </select>
          </label>
          <label class="settings-field">
            Comparison test (optional)
            <select
              id="stats-test"
              v-model="test"
              :disabled="pending || !tests.length"
            >
              <option :value="null">No comparison</option>
              <option
                v-for="option in tests"
                :key="option.value"
                :value="option.value"
              >
                {{ option.title }}
              </option>
            </select>
          </label>
        </div>
        <p class="text-body-2 mb-2">
          {{ analysis.skipped }} of {{ dataset.rows.length }} rows excluded.
          Rows need a finite numeric outcome and, when grouping, a nonblank
          group.
        </p>
        <p v-if="analysis.repeatedParticipants" class="text-body-2 mb-2">
          Independent-group tests need one usable row per participant with a
          participant code. You can still summarize and chart these data.
        </p>
        <p v-else-if="group !== null && !tests.length" class="text-body-2 mb-2">
          Comparison tests require at least two groups with at least two values
          each.
        </p>
        <template v-if="test === 'paired'">
          <div class="settings-grid">
            <label class="settings-field">
              First condition
              <select v-model="pairFirst" :disabled="pending">
                <option v-for="label in pairGroups" :key="label">
                  {{ label }}
                </option>
              </select>
            </label>
            <label class="settings-field">
              Second condition
              <select v-model="pairSecond" :disabled="pending">
                <option
                  v-for="label in pairGroups.filter(
                    label => label !== pairFirst,
                  )"
                  :key="label"
                >
                  {{ label }}
                </option>
              </select>
            </label>
          </div>
          <p class="text-body-2 mb-2">
            {{ paired.pairs.length }} complete pairs ·
            {{ paired.unmatched }} unpaired participants. Repeated trials are
            averaged within each participant and condition. The test requires at
            least two complete pairs and assumes the paired differences are
            approximately normal.
          </p>
        </template>
        <p v-else-if="test" class="text-body-2 mb-2">
          Use independent observations and check that the outcome is
          approximately normal within each group.
          {{
            test === 'anova'
              ? 'One-way ANOVA also assumes similar group variances.'
              : 'Welch’s test allows unequal group variances.'
          }}
        </p>
        <div class="d-flex flex-wrap ga-2 mt-3">
          <v-btn
            color="primary"
            type="submit"
            :loading="pending"
            :disabled="
              !analysis.samples.size ||
              (test === 'paired' && paired.pairs.length < 2)
            "
          >
            Calculate
          </v-btn>
          <v-btn
            variant="outlined"
            prepend-icon="mdi-chart-bar"
            :disabled="pending || !analysis.samples.size"
            @click="showChart"
          >
            Generate chart
          </v-btn>
        </div>
      </form>
    </v-card>

    <p v-if="pending" role="status" class="mt-4">Calculating statistics…</p>

    <section
      v-if="result && workspace === 'stats'"
      class="mt-7"
      aria-labelledby="stats-results"
      aria-live="polite"
    >
      <div class="d-flex flex-wrap align-center ga-3 mb-3">
        <div class="mr-auto">
          <h2 id="stats-results" class="text-h6">Descriptive statistics</h2>
          <p class="text-medium-emphasis">
            {{ result.name }} · {{ result.outcome
            }}<span v-if="result.grouping"> by {{ result.grouping }}</span>
          </p>
        </div>
        <v-btn v-if="chartDataset" variant="outlined" @click="showChart"
          >Visualize selection</v-btn
        >
        <v-menu v-if="experimentTable">
          <template #activator="{ props: menuProps }">
            <v-btn v-bind="menuProps" variant="outlined" :loading="exporting">
              Download statistics
            </v-btn>
          </template>
          <v-list>
            <v-list-item
              v-for="[format, label] in exportFormats"
              :key="format"
              :title="label"
              @click="exportStats(format)"
            />
          </v-list>
        </v-menu>
        <v-btn v-else variant="outlined" @click="exportStats()"
          >Download statistics CSV</v-btn
        >
        <v-btn
          variant="outlined"
          :loading="exportingStatistics"
          @click="exportStatisticsPython"
        >
          Download statistics Python script
        </v-btn>
      </div>
      <v-table>
        <thead v-if="result.grouping">
          <tr>
            <th scope="col">Measure</th>
            <th v-for="label in result.labels" :key="label" scope="col">
              {{ label }}
            </th>
          </tr>
        </thead>
        <tbody>
          <tr v-for="[key, label] in measures" :key="key">
            <th scope="row">{{ label }}</th>
            <td v-for="(summary, index) in result.summaries" :key="index">
              {{ display(summary[key]) }}
            </td>
          </tr>
        </tbody>
      </v-table>
      <v-card v-if="result.comparison" variant="outlined" class="pa-5 mt-5">
        <h3 class="text-h6 mb-2">{{ result.test }}</h3>
        <p class="text-body-2 mb-2">
          {{ result.comparisonLabels.join(' vs ') }}
        </p>
        <v-table density="compact">
          <tbody>
            <template v-for="[key, label] in comparisonMeasures" :key="key">
              <tr v-if="key in result.comparison">
                <th scope="row">{{ label }}</th>
                <td>{{ display(result.comparison[key]) }}</td>
              </tr>
            </template>
          </tbody>
        </v-table>
        <p class="text-body-2 mt-3">
          {{
            result.comparison.p_value === null
              ? 'The test could not estimate a p-value for these samples. Check the variation within groups.'
              : 'Use the group summaries to judge the size and practical importance of differences.'
          }}
        </p>
      </v-card>
      <StatsSummaryChart
        v-if="result.grouping && result.labels.length <= 30"
        :result="result"
      />
    </section>
    <CsvExperimentOverview
      v-if="experimentTable"
      v-show="workspace === 'charts'"
      :dataset="experimentTable"
      :test-result="result"
    />
    <section
      v-if="source === 'study' && studyId && workspace === 'charts'"
      class="mt-6"
      aria-labelledby="study-overview"
    >
      <h2 id="study-overview" class="text-h5 mb-4">Experiment overview</h2>
      <StudyReports :key="studyId" :study-id="studyId" :workspace="workspace" />
    </section>
    <v-expansion-panels
      v-if="source === 'study' && studyId && workspace === 'stats'"
      :key="studyId"
      class="mt-5"
    >
      <v-expansion-panel title="Study reports">
        <v-expansion-panel-text>
          <StudyReports :study-id="studyId" :workspace="workspace" />
        </v-expansion-panel-text>
      </v-expansion-panel>
    </v-expansion-panels>
  </v-container>
</template>

<style scoped>
.stats-page {
  width: 100%;
  max-width: 70rem;
  min-width: 0;
  overflow-wrap: anywhere;
}
.csv-drop {
  border: 1px dashed rgba(var(--v-theme-on-surface), 0.42);
  border-radius: 8px;
  padding: 1rem;
}
.csv-drop--active {
  border-color: rgb(var(--v-theme-primary));
  background: rgba(var(--v-theme-primary), 0.08);
}
.source-grid,
.settings-grid {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(min(100%, 13rem), 1fr));
  gap: 0.75rem;
}
.settings-grid {
  margin-bottom: 1rem;
}
.settings-field {
  display: grid;
  gap: 0.25rem;
  font-size: 0.875rem;
}
.settings-field select {
  appearance: auto;
  min-height: 2.75rem;
  width: 100%;
  border: 1px solid rgba(var(--v-theme-on-surface), 0.42);
  border-radius: 4px;
  padding-inline: 0.75rem;
}
.settings-field select:disabled {
  opacity: 0.55;
}
.source-button {
  height: auto;
  min-height: 5rem;
  text-transform: none;
  letter-spacing: normal;
}
.source-button :deep(.v-btn__content) {
  min-width: 0;
  align-items: flex-start;
  flex-direction: column;
  gap: 0.25rem;
  padding-block: 0.75rem;
  text-align: left;
  white-space: normal;
}
.source-button span {
  font-weight: 400;
}
</style>
