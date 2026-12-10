<script setup>
import {
  computed,
  nextTick,
  onBeforeUnmount,
  ref,
  shallowRef,
  watch,
} from 'vue'
import { useRoute, useRouter } from 'vue-router'
import api from '@/axiosInstance'
import { auth } from '@/stores/auth'
import StudySelector from '@/components/analytics/StudySelector.vue'
import ResearchSelect from '@/components/research/ResearchSelect.vue'
import ResearchTable from '@/components/research/ResearchTable.vue'
import ResearchPlot from '@/components/research/ResearchPlot.vue'
import ResearchResults from '@/components/research/ResearchResults.vue'
import ResearchChartData from '@/components/research/ResearchChartData.vue'
import { surveyNames } from '@/utility/ratingQuestionnaires'
import {
  makeDataset,
  readCsv,
  maxCsvBytes,
  maxProjectBytes,
  csvText,
  datasetRows,
} from '@/utility/research/dataset'
import {
  analysisDefaults,
  assumptions,
  groupValues,
  initialSelection,
  pairTable,
  prepareAnalysis,
  tests,
  wideRows,
} from '@/utility/research/analysis'
import {
  chartDefaults,
  chartTypes,
  createResearchChart,
} from '@/utility/research/chart'
import {
  readProject,
  resultRecord,
  writeProject,
} from '@/utility/research/project'
import {
  chartImage,
  chartPackage,
  chartScript,
  downloadFile,
  resultCsv,
} from '@/utility/research/export'

const props = defineProps({ studyId: { type: String, default: null } })
const route = useRoute()
const router = useRouter()
const dataset = shallowRef(null)
const selection = ref({ ...analysisDefaults })
const chart = ref({ ...chartDefaults })
const result = shallowRef(null)
const model = shallowRef(null)
const previousDataset = shallowRef(null)
const removedChart = shallowRef(null)
const restored = ref(false)
const plot = ref(null)
const datasetHeading = ref(null)
const chartHeading = ref(null)
const chartReviewHeading = ref(null)
const status = ref('')
const importError = ref('')
const analysisError = ref('')
const chartError = ref('')
const exportError = ref('')
const reading = ref(false)
const pending = ref(false)
const exporting = ref(false)
const exportChoice = ref('')
const showStudy = ref(route.query.source === 'study')
const showPaste = ref(false)
const pasted = ref('')
const studyKinds = ref([])
let importRequest
let analysisRequest
let generation = 0
let replacing = false

const options = values =>
  Object.entries(values).map(([value, title]) => ({ value, title }))
const analysisOptions = options(tests)
const chartOptions = options(chartTypes)
const fieldOptions = computed(() =>
  (dataset.value?.fields ?? []).map(field => ({
    title: field.title,
    value: field.index,
  })),
)
const numericOptions = computed(() =>
  fieldOptions.value.filter(field => dataset.value.fields[field.value].numeric),
)
const previewColumns = computed(
  () =>
    dataset.value?.fields.map(({ index, title, type, missing }) => [
      index,
      title,
      missing ? `${type} · ${missing} blank` : type,
    ]) ?? [],
)
const groupOptions = computed(() =>
  fieldOptions.value.filter(field => field.value !== selection.value.outcome),
)
const participantOptions = computed(() =>
  groupOptions.value.filter(
    field =>
      field.value !== selection.value.group &&
      field.value !== selection.value.secondOutcome,
  ),
)
const horizontalOptions = computed(() =>
  numericOptions.value.filter(
    field =>
      field.value !== selection.value.outcome &&
      field.value !== selection.value.group,
  ),
)
const levels = computed(() =>
  (dataset.value ? groupValues(dataset.value, selection.value.group) : []).map(
    value => ({ title: value, value }),
  ),
)
const paired = computed(() => selection.value.test === 'paired')
const longPair = computed(
  () => paired.value && selection.value.layout === 'long',
)
const widePair = computed(
  () => paired.value && selection.value.layout === 'wide',
)
const twoGroups = computed(
  () =>
    longPair.value || ['independent', 'welch'].includes(selection.value.test),
)
const needsX = computed(() => ['scatter', 'line'].includes(chart.value.type))
const preflight = computed(() => {
  if (!dataset.value || !selection.value.test) return { input: null, error: '' }
  try {
    return { input: prepareAnalysis(dataset.value, selection.value), error: '' }
  } catch (error) {
    return { input: null, error: error.message }
  }
})
const chartCheck = computed(() => {
  if (!dataset.value || !chart.value.type) return ''
  if (chart.value.comparison && !preflight.value.input)
    return 'Complete the comparison selections first.'
  if (
    !numericOptions.value.some(field => field.value === selection.value.outcome)
  )
    return 'Choose a numeric measurement in Variables.'
  if (
    needsX.value &&
    !horizontalOptions.value.some(field => field.value === chart.value.x)
  )
    return 'Choose a horizontal variable for this chart.'
  if (selection.value.outcome === selection.value.group)
    return 'Choose a separate grouping column in Variables.'
  return ''
})
const widePreview = computed(() => {
  if (
    !dataset.value ||
    !longPair.value ||
    !dataset.value.fields[selection.value.outcome]?.numeric
  )
    return null
  try {
    return pairTable(dataset.value, selection.value)
  } catch {
    return null
  }
})
const exportFormats = computed(() => [
  { value: 'data', title: 'Dataset CSV · JASP, R, Python, Excel' },
  ...(widePreview.value
    ? [{ value: 'wide', title: 'Paired dataset CSV · One row per participant' }]
    : []),
  ...(result.value
    ? [
        { value: 'results-csv', title: 'Results CSV · Spreadsheet or report' },
        { value: 'results-json', title: 'Results JSON · Structured results' },
      ]
    : []),
  ...(model.value
    ? [
        { value: 'png', title: 'Chart PNG · Image for slides or reports' },
        { value: 'svg', title: 'Chart SVG · Scalable vector image' },
        { value: 'zip', title: 'Python package · Script and chart CSV' },
        { value: 'py', title: 'Python script · Use with chart-data.csv' },
        {
          value: 'chart-data',
          title: 'Chart data CSV · Input for Python script',
        },
      ]
    : []),
  { value: 'project', title: 'Project JSON · Reopen in Fulcrum' },
])

function cancelAnalysis() {
  analysisRequest?.abort()
  analysisRequest = null
  pending.value = false
}

function stopAnalysis() {
  cancelAnalysis()
  status.value = 'Analysis canceled.'
}

function updateSelection(key, value) {
  const next = { ...selection.value, [key]: value }
  if (key === 'group') {
    next.first = ''
    next.second = ''
    if (next.participant === value) next.participant = null
  }
  if (key === 'outcome') {
    if (next.group === value) {
      next.group = null
      next.first = ''
      next.second = ''
    }
    if (next.participant === value) next.participant = null
    if (next.secondOutcome === value) next.secondOutcome = null
    if (chart.value.x === value) chart.value = { ...chart.value, x: null }
  }
  if (key === 'secondOutcome' && next.participant === value)
    next.participant = null
  selection.value = next
}

watch(
  selection,
  (next, previous) => {
    if (replacing) return
    const hadResult = !!result.value || pending.value
    cancelAnalysis()
    result.value = null
    restored.value = false
    analysisError.value = ''
    if (
      chart.value.comparison ||
      next.outcome !== previous.outcome ||
      next.group !== previous.group
    ) {
      model.value = null
      removedChart.value = null
      chartError.value = ''
    }
    status.value = hadResult
      ? 'Selection updated. Run the analysis again to refresh results.'
      : 'Selection updated.'
  },
  { flush: 'sync' },
)

watch(
  chart,
  () => {
    if (replacing) return
    if (model.value)
      status.value = 'Chart settings updated. Generate the chart to apply them.'
    model.value = null
    removedChart.value = null
    chartError.value = ''
  },
  { deep: true, flush: 'sync' },
)

watch(exportFormats, formats => {
  if (!formats.some(item => item.value === exportChoice.value))
    exportChoice.value = ''
})

function snapshot() {
  return {
    dataset: dataset.value,
    selection: selection.value,
    chart: { ...chart.value },
    result: result.value,
    model: model.value,
    restored: restored.value,
  }
}

function activate(load, message, undoable = true) {
  if (undoable && dataset.value) previousDataset.value = snapshot()
  cancelAnalysis()
  replacing = true
  dataset.value = load.dataset
  selection.value = load.selection ?? initialSelection(load.dataset)
  chart.value = load.chart ?? { ...chartDefaults }
  result.value = load.result ?? null
  model.value = load.model ?? null
  restored.value = load.restored ?? !!load.result
  replacing = false
  removedChart.value = null
  exportChoice.value = ''
  importError.value =
    analysisError.value =
    chartError.value =
    exportError.value =
      ''
  status.value = message
  nextTick(() => datasetHeading.value?.focus())
}

function restoreDataset() {
  const last = previousDataset.value
  previousDataset.value = null
  activate(last, `Restored ${last.dataset.name}.`, false)
}

function beginReading() {
  importRequest?.abort()
  generation++
  reading.value = true
  importError.value = ''
  return generation
}

function cancelImport() {
  generation++
  importRequest?.abort()
  reading.value = false
  status.value = 'Import canceled.'
}

async function importFile(event) {
  const file = event.target.files[0]
  event.target.value = ''
  if (!file) return
  const request = beginReading()
  const project = /\.json$/i.test(file.name)
  try {
    if (file.size > (project ? maxProjectBytes : maxCsvBytes))
      throw new Error(
        project
          ? 'Choose a project of 16 MB or less.'
          : 'Choose a CSV file of 5 MB or less.',
      )
    let raw
    try {
      raw = new TextDecoder('utf-8', { fatal: true }).decode(
        await file.arrayBuffer(),
      )
    } catch {
      throw new Error('Save the file with UTF-8 encoding and choose it again.')
    }
    if (request !== generation) return
    const load = project
      ? readProject(raw)
      : { dataset: readCsv(raw, file.name) }
    activate(
      load,
      `Imported ${load.dataset.name} with ${load.dataset.rows.length} observations.`,
    )
  } catch (error) {
    if (request === generation) importError.value = error.message
  } finally {
    if (request === generation) reading.value = false
  }
}

const isMeowraShortcut = () => /^dr\.?\s+meowra$/i.test(pasted.value.trim())

function submitPasteShortcut(event) {
  if (event.isComposing || reading.value || !isMeowraShortcut()) return
  event.preventDefault()
  importPaste()
}

function importPaste() {
  importError.value = ''
  if (isMeowraShortcut()) {
    const { href } = router.resolve({ name: 'DrMeowra' })
    window.open(href, '_blank', 'noopener')
    return
  }
  try {
    const imported = readCsv(
      pasted.value,
      'Pasted dataset',
      pasted.value.split(/\r?\n/, 1)[0].includes('\t') ? '\t' : ',',
    )
    activate(
      { dataset: imported },
      `Imported ${imported.rows.length} pasted observations.`,
    )
    pasted.value = ''
    showPaste.value = false
  } catch (error) {
    importError.value = error.message
  }
}

const requestedKind = computed(() =>
  route.query.dataset === 'custom' ||
  Object.hasOwn(surveyNames, route.query.dataset)
    ? route.query.dataset
    : 'trials',
)
const studyOptions = computed(() => [
  { value: 'trials', title: 'Trial durations' },
  ...studyKinds.value.map(value => ({
    value,
    title: `${surveyNames[value] ?? 'Custom survey'} responses`,
  })),
])
function selectStudy(id, kind) {
  router.replace({
    name: 'StatsEngine',
    query: {
      study: id,
      dataset: kind === 'trials' ? undefined : kind,
      source: 'study',
    },
  })
}

async function loadStudy() {
  if (!props.studyId) return
  const request = beginReading()
  importRequest = new AbortController()
  const { signal } = importRequest
  const kind = requestedKind.value
  studyKinds.value = kind === 'trials' ? [] : [kind]
  const id = encodeURIComponent(props.studyId)
  const requestOptions = { signal, timeout: 30_000 }
  try {
    void api
      .post('/load_study', { studyID: props.studyId }, requestOptions)
      .then(({ data }) => {
        if (request !== generation) return
        studyKinds.value = [
          ...new Set([
            ...studyKinds.value,
            ...(data.studyFlow ?? [])
              .filter(
                block =>
                  block.kind === 'survey' &&
                  (block.format === 'custom' ||
                    Object.hasOwn(surveyNames, block.format)),
              )
              .map(block => block.format),
          ]),
        ]
      })
      .catch(() => {})
    let loaded
    const url =
      kind === 'trials'
        ? `/analytics/${id}/analysis-dataset`
        : `/studies/${id}/survey-export/${kind}`
    const { data } = await api.get(
      url,
      kind === 'trials'
        ? requestOptions
        : { ...requestOptions, responseType: 'text' },
    )
    if (request !== generation) return
    if (kind === 'trials') {
      if (!Array.isArray(data?.rows))
        throw new Error('The study data service is unavailable. Try again.')
      if (!data.rows.length)
        throw new Error(
          'This study has no trials from completed, valid sessions.',
        )
      loaded = makeDataset(
        data.name,
        data.headers,
        data.rows.map(row => row.map(value => String(value ?? ''))),
      )
    } else {
      loaded = readCsv(
        data,
        `Study ${props.studyId} · ${surveyNames[kind] ?? 'Custom survey'} responses`,
      )
    }
    activate(
      { dataset: loaded },
      `Loaded ${loaded.name} with ${loaded.rows.length} observations.`,
    )
  } catch (error) {
    if (request !== generation) return
    importError.value =
      error.response?.status === 401
        ? 'Sign in to use study data.'
        : error.response?.status === 403
          ? 'You do not have access to this study. Choose another study or ask the study owner for access.'
          : (error.response?.data?.error ?? error.message)
  } finally {
    if (request === generation) reading.value = false
  }
}

watch(
  [() => props.studyId, requestedKind],
  ([id]) => {
    if (id) {
      showStudy.value = true
      void loadStudy()
    } else if (importRequest && reading.value) cancelImport()
  },
  { immediate: true },
)
onBeforeUnmount(() => {
  generation++
  importRequest?.abort()
  cancelAnalysis()
})

async function runAnalysis() {
  const input = preflight.value.input
  if (!input || pending.value) return
  const selected = selection.value
  const source = dataset.value
  analysisError.value = ''
  const request = new AbortController()
  analysisRequest = request
  pending.value = true
  status.value = 'Running analysis…'
  try {
    const { data } = await api.post(
      '/stats/describe',
      {
        samples: input.samples,
        test: selected.test === 'descriptive' ? null : selected.test,
        ...(input.pairs ? { pairs: input.pairs } : {}),
      },
      { signal: request.signal, timeout: 30_000 },
    )
    if (request.signal.aborted) return
    result.value = resultRecord(source, selected, input, data)
    restored.value = false
    status.value =
      'Analysis complete. Results are ready to review and download.'
  } catch (error) {
    if (request.signal.aborted) return
    analysisError.value =
      error.response?.data?.error ??
      'The analysis service could not finish. Check the connection and try again.'
    status.value = 'Analysis could not finish.'
  } finally {
    if (analysisRequest === request) {
      analysisRequest = null
      pending.value = false
    }
  }
}

function resetAnalysis() {
  selection.value = {
    ...selection.value,
    test: '',
    first: '',
    second: '',
    secondOutcome: null,
    layout: 'long',
  }
  if (chart.value.comparison)
    chart.value = { ...chart.value, comparison: false }
  status.value = 'Analysis reset. Your shared variables are still selected.'
}

function suggestChart() {
  const comparison = selection.value.test !== 'descriptive'
  chart.value = {
    ...chartDefaults,
    type: comparison ? 'box' : 'histogram',
    comparison,
  }
  status.value = `${chartTypes[chart.value.type]} selected. Review the chart settings and generate it when ready.`
  nextTick(() => chartHeading.value?.focus())
}

function generate() {
  if (chartCheck.value || !chart.value.type) return
  chartError.value = ''
  try {
    model.value = createResearchChart(dataset.value, selection.value, {
      ...chart.value,
    })
    removedChart.value = null
    status.value = 'Chart ready to review and download.'
    nextTick(() => chartReviewHeading.value?.focus())
  } catch (error) {
    chartError.value = error.message
  }
}

function removeChart() {
  removedChart.value = model.value
  model.value = null
  status.value = 'Chart removed. You can undo the removal.'
}

function resetChart() {
  chart.value = { ...chartDefaults }
  status.value = 'Chart settings reset.'
}

function undoRemoval() {
  model.value = removedChart.value
  removedChart.value = null
  status.value = 'Chart restored.'
}

function omissionText(data, isPaired) {
  const messages = []
  const rows = count => (count === 1 ? 'row' : 'rows')
  if (data.missing)
    messages.push(
      isPaired
        ? `${data.missing} incomplete ${data.missing === 1 ? 'pair' : 'pairs'}`
        : `${data.missing} ${rows(data.missing)} with missing values or groups`,
    )
  if (data.other)
    messages.push(`${data.other} ${rows(data.other)} from other groups`)
  if (data.unassigned)
    messages.push(
      `${data.unassigned} ${rows(data.unassigned)} without a condition`,
    )
  return messages.join(' · ')
}

async function exportSelected() {
  if (!exportChoice.value || exporting.value) return
  const format = exportChoice.value
  const source = dataset.value
  const record = result.value
  const plotted = model.value
  const csv = (name, rows) =>
    downloadFile(name, csvText(rows), 'text/csv;charset=utf-8')
  const json = (name, raw) => downloadFile(name, raw, 'application/json')
  exportError.value = ''
  exporting.value = true
  try {
    if (format === 'data') csv('dataset.csv', datasetRows(source))
    if (format === 'wide')
      csv('paired-dataset.csv', wideRows(source, selection.value))
    if (format === 'chart-data')
      csv('chart-data.csv', datasetRows(plotted.source))
    if (format === 'project')
      json(
        'fulcrum-project.json',
        writeProject(source, selection.value, chart.value, record, !!plotted),
      )
    if (format === 'results-json')
      json('analysis-results.json', JSON.stringify(record, null, 2))
    if (format === 'results-csv')
      downloadFile(
        'analysis-results.csv',
        resultCsv(record),
        'text/csv;charset=utf-8',
      )
    if (format === 'py')
      downloadFile('plot.py', chartScript(plotted), 'text/x-python')
    if (format === 'zip')
      downloadFile(
        'fulcrum-python-chart.zip',
        chartPackage(plotted, source),
        'application/zip',
      )
    if (format === 'png' || format === 'svg')
      downloadFile(
        `fulcrum-chart.${format}`,
        await chartImage(plot.value.element(), format),
      )
    status.value = 'Download started. Open the downloaded file to continue.'
  } catch (error) {
    exportError.value = error.message
  } finally {
    exporting.value = false
  }
}
</script>

<template>
  <v-container class="research-workspace">
    <header class="workspace-header">
      <h1>Research workspace</h1>
      <p>
        Inspect your data, run a statistical test, and create a chart in one
        place.
      </p>
      <nav aria-label="Workspace sections" class="workspace-nav">
        <a href="#data">Data</a>
        <template v-if="dataset">
          <a href="#variables">Variables</a><a href="#analyze">Analyze</a>
          <a href="#visualize">Visualize</a><a href="#export">Export</a>
        </template>
      </nav>
    </header>

    <section id="data" class="workspace-panel" aria-labelledby="data-heading">
      <h2 id="data-heading" ref="datasetHeading" tabindex="-1">Dataset</h2>
      <div v-if="dataset" class="dataset-name">
        <strong>{{ dataset.name }}</strong>
        <span
          >{{ dataset.rows.length.toLocaleString() }} observations ·
          {{ dataset.fields.length }} variables</span
        >
      </div>
      <div class="source-actions">
        <label class="control file-control">
          <span>{{
            dataset
              ? 'Open another CSV or project'
              : 'Open a CSV or Fulcrum project'
          }}</span>
          <input
            type="file"
            accept=".csv,.json,text/csv,application/json"
            :disabled="reading"
            aria-describedby="file-help"
            @change="importFile"
          />
        </label>
        <v-btn
          variant="outlined"
          :aria-expanded="showStudy"
          @click="showStudy = !showStudy"
          >Use study data</v-btn
        >
        <v-btn
          variant="text"
          :aria-expanded="showPaste"
          @click="showPaste = !showPaste"
          >Paste table</v-btn
        >
        <v-btn v-if="reading" variant="text" @click="cancelImport"
          >Cancel import</v-btn
        >
        <v-btn
          v-if="previousDataset"
          variant="text"
          :disabled="reading"
          @click="restoreDataset"
          >Undo dataset change</v-btn
        >
      </div>
      <p id="file-help" class="hint">
        Use unique column headers and leave missing values blank. CSV limit 5 MB
        and 50,000 rows.
      </p>
      <div v-if="showStudy" class="study-controls">
        <StudySelector
          v-if="auth.isAuthenticated"
          :study-id="studyId"
          :disabled="reading"
          @study-selected="selectStudy($event, 'trials')"
        />
        <v-btn v-else :to="{ name: 'UserLogin' }" variant="outlined"
          >Sign in to use study data</v-btn
        >
        <ResearchSelect
          v-if="studyId && studyOptions.length > 1"
          label="Study dataset"
          empty="trials"
          :options="studyOptions.filter(option => option.value !== 'trials')"
          placeholder="Trial durations"
          :model-value="requestedKind"
          @update:model-value="selectStudy(studyId, $event)"
        />
        <v-btn
          v-if="studyId && importError && !reading"
          variant="text"
          @click="loadStudy"
          >Retry loading study</v-btn
        >
      </div>
      <form v-if="showPaste" class="paste-form" @submit.prevent="importPaste">
        <label class="control"
          ><span>CSV or spreadsheet cells with headers</span
          ><textarea
            v-model="pasted"
            class="research-input"
            rows="4"
            @keydown.enter.exact="submitPasteShortcut"
          />
        </label>
        <div class="button-row">
          <v-btn type="submit" color="primary" :disabled="!pasted || reading"
            >Import pasted table</v-btn
          >
          <v-btn variant="text" @click="showPaste = false">Cancel paste</v-btn>
        </div>
      </form>
      <p v-if="reading" role="status">Reading dataset…</p>
      <p v-if="importError" class="failure" role="alert">{{ importError }}</p>
      <ResearchTable
        v-if="dataset"
        :columns="previewColumns"
        :rows="dataset.rows"
        caption="Dataset observations"
        row-label="observations"
        :page-size="5"
        class="preview-table"
      />
      <p v-if="dataset && !numericOptions.length" class="hint">
        Analysis and charts require a numeric column. Correct mixed values in a
        copy of the source file and import it again.
      </p>
    </section>

    <template v-if="dataset">
      <section
        id="variables"
        class="workspace-panel"
        aria-labelledby="variables-heading"
      >
        <h2 id="variables-heading">Variables</h2>
        <div class="control-grid">
          <ResearchSelect
            label="Numeric measurement"
            :options="numericOptions"
            :model-value="selection.outcome"
            @update:model-value="updateSelection('outcome', $event)"
          />
          <ResearchSelect
            label="Group or condition"
            placeholder="No grouping"
            :options="groupOptions"
            :model-value="selection.group"
            @update:model-value="updateSelection('group', $event)"
          />
        </div>
        <p class="hint">
          The measurement and grouping are shared by analyses and charts.
          <template v-if="levels.length"
            >{{ levels.length }} groups in the selected column.</template
          >
        </p>
      </section>

      <div class="workbench">
        <section
          id="analyze"
          class="workspace-panel"
          aria-labelledby="analyze-heading"
        >
          <h2 id="analyze-heading">Analyze</h2>
          <form class="step-form" @submit.prevent="runAnalysis">
            <ResearchSelect
              label="Analysis"
              placeholder="Choose an analysis"
              :options="analysisOptions"
              empty=""
              :model-value="selection.test"
              @update:model-value="updateSelection('test', $event)"
            />
            <template v-if="selection.test && selection.test !== 'descriptive'">
              <p class="hint">
                {{ assumptions[selection.test] }}
                <template v-if="selection.test !== 'anova'"
                  >The t-test is two-sided.</template
                >
              </p>
              <fieldset v-if="paired">
                <legend>How are observations paired?</legend>
                <label
                  ><input
                    type="radio"
                    name="pair-layout"
                    value="long"
                    :checked="longPair"
                    @change="updateSelection('layout', 'long')"
                  />
                  One row per condition</label
                >
                <label
                  ><input
                    type="radio"
                    name="pair-layout"
                    value="wide"
                    :checked="widePair"
                    @change="updateSelection('layout', 'wide')"
                  />
                  Both measurements on the same row</label
                >
              </fieldset>
              <ResearchSelect
                :label="
                  longPair ? 'Participant ID' : 'Participant ID (optional)'
                "
                :placeholder="longPair ? 'Choose an ID column' : 'No ID check'"
                :options="participantOptions"
                :model-value="selection.participant"
                @update:model-value="updateSelection('participant', $event)"
              />
              <p v-if="widePair" class="hint">
                Each row must contain measurements from the same participant.
              </p>
            </template>
            <div v-if="twoGroups" class="control-grid">
              <ResearchSelect
                label="First group"
                :options="levels"
                empty=""
                :model-value="selection.first"
                @update:model-value="updateSelection('first', $event)"
              />
              <ResearchSelect
                label="Second group"
                :options="levels"
                empty=""
                :model-value="selection.second"
                @update:model-value="updateSelection('second', $event)"
              />
            </div>
            <ResearchSelect
              v-if="widePair"
              label="Second numeric measurement"
              :options="
                numericOptions.filter(
                  field => field.value !== selection.outcome,
                )
              "
              :model-value="selection.secondOutcome"
              @update:model-value="updateSelection('secondOutcome', $event)"
            />
            <div v-if="preflight.input" class="input-summary">
              <p>
                {{
                  preflight.input.labels.length <= 8
                    ? preflight.input.labels
                        .map(
                          (label, index) =>
                            label +
                            ' (N = ' +
                            preflight.input.samples[index].length +
                            ')',
                        )
                        .join(' · ')
                    : preflight.input.labels.length + ' groups'
                }}
              </p>
              <p v-if="omissionText(preflight.input, paired)">
                This analysis will leave out
                {{ omissionText(preflight.input, paired) }}. Your source data
                stays intact.
              </p>
            </div>
            <p v-if="preflight.error" class="hint">{{ preflight.error }}</p>
            <p v-if="analysisError" class="failure" role="alert">
              {{ analysisError }}
            </p>
            <div class="button-row">
              <v-btn
                type="submit"
                color="primary"
                :loading="pending"
                :disabled="!preflight.input || pending"
                >Run analysis</v-btn
              >
              <v-btn v-if="pending" variant="text" @click="stopAnalysis"
                >Cancel analysis</v-btn
              >
              <v-btn
                v-else-if="selection.test"
                variant="text"
                @click="resetAnalysis"
                >Reset analysis</v-btn
              >
            </div>
          </form>

          <div v-if="result" class="results">
            <ResearchResults :result="result" :restored="restored" />
            <v-btn variant="outlined" class="mt-3" @click="suggestChart">
              Use suggested
              {{ selection.test === 'descriptive' ? 'histogram' : 'box plot' }}
            </v-btn>
          </div>
        </section>

        <section
          id="visualize"
          class="workspace-panel"
          aria-labelledby="chart-heading"
        >
          <h2 id="chart-heading" ref="chartHeading" tabindex="-1">Visualize</h2>
          <form class="step-form" @submit.prevent="generate">
            <ResearchSelect
              label="Chart type"
              placeholder="Choose a chart"
              :options="chartOptions"
              empty=""
              :model-value="chart.type"
              @update:model-value="
                chart = { ...chart, type: $event, comparison: false }
              "
            />
            <label
              v-if="
                chart.type === 'box' &&
                (chart.comparison ||
                  (result && selection.test !== 'descriptive'))
              "
              class="check-control"
            >
              <input v-model="chart.comparison" type="checkbox" /> Use only
              observations from the analysis
            </label>
            <p v-if="chart.type === 'bar'" class="hint">
              Bars show the mean of the selected measurement for each group.
            </p>
            <p v-else-if="chart.type === 'box'" class="hint">
              Boxes show the middle half of each group. Whiskers span the
              minimum to the maximum.
            </p>
            <p v-else-if="chart.type === 'line'" class="hint">
              Lines connect the mean at each horizontal value, in numeric order.
            </p>
            <ResearchSelect
              v-if="needsX"
              v-model="chart.x"
              label="Horizontal variable"
              :options="horizontalOptions"
            />
            <details v-if="chart.type">
              <summary>Title, axes, and appearance</summary>
              <div class="control-grid appearance">
                <label class="control"
                  ><span>Chart title</span
                  ><input
                    v-model="chart.title"
                    class="research-input"
                    placeholder="Automatic"
                    maxlength="100"
                /></label>
                <label class="control"
                  ><span>Horizontal axis label</span
                  ><input
                    v-model="chart.xLabel"
                    class="research-input"
                    placeholder="Automatic"
                    maxlength="100"
                /></label>
                <label class="control"
                  ><span>Vertical axis label</span
                  ><input
                    v-model="chart.yLabel"
                    class="research-input"
                    placeholder="Automatic"
                    maxlength="100"
                /></label>
                <label class="control"
                  ><span>Primary chart color</span
                  ><input
                    v-model="chart.color"
                    class="research-input color-input"
                    type="color"
                /></label>
                <label
                  v-if="
                    selection.group !== null &&
                    (needsX || chart.type === 'histogram')
                  "
                  class="check-control"
                  ><input v-model="chart.legend" type="checkbox" /> Show group
                  legend</label
                >
              </div>
            </details>
            <p v-if="chartCheck" class="hint">{{ chartCheck }}</p>
            <p v-if="chartError" class="failure" role="alert">
              {{ chartError }}
            </p>
            <div class="button-row">
              <v-btn
                type="submit"
                color="primary"
                :disabled="!chart.type || !!chartCheck"
                >Generate chart</v-btn
              >
              <v-btn v-if="chart.type" variant="text" @click="resetChart"
                >Reset chart</v-btn
              >
              <v-btn v-if="removedChart" variant="text" @click="undoRemoval"
                >Undo chart removal</v-btn
              >
            </div>
          </form>
        </section>
      </div>

      <section
        v-if="model"
        class="workspace-panel chart-review"
        aria-labelledby="chart-review-heading"
      >
        <div class="review-header">
          <h2 id="chart-review-heading" ref="chartReviewHeading" tabindex="-1">
            Chart preview
          </h2>
          <v-btn variant="text" @click="removeChart">Remove chart</v-btn>
        </div>
        <p v-if="model.excluded" class="hint">
          {{ model.excluded }} rows are outside the preview because a required
          value is missing.
        </p>
        <ResearchPlot ref="plot" :model="model" />
        <ResearchChartData :model="model" />
      </section>

      <section
        id="export"
        class="workspace-panel"
        aria-labelledby="export-heading"
      >
        <h2 id="export-heading">Export</h2>
        <div class="export-controls">
          <ResearchSelect
            v-model="exportChoice"
            label="Download format"
            placeholder="Choose what to download"
            empty=""
            :options="exportFormats"
          />
          <v-btn
            color="primary"
            :disabled="!exportChoice || exporting"
            :loading="exporting"
            @click="exportSelected"
            >Download</v-btn
          >
        </div>
        <p v-if="exportChoice === 'wide'" class="hint">
          Includes {{ widePreview.rows.length }} participant rows from the
          selected conditions. Unmatched values remain blank.
          {{ widePreview.other + widePreview.unassigned }} rows outside those
          conditions are omitted.
        </p>
        <p v-if="exportChoice === 'project'" class="hint">
          Includes the dataset, settings, and any results shown in the
          workspace.
        </p>
        <p v-if="exportChoice === 'py'" class="hint">
          Download Chart data CSV as well and put both files in the same folder.
        </p>
        <p v-if="exportError" class="failure" role="alert">{{ exportError }}</p>
      </section>
    </template>
    <div class="feedback" role="status" aria-live="polite" aria-atomic="true">
      {{ status }}
    </div>
  </v-container>
</template>

<style>
.research-workspace {
  max-width: 1240px;
  padding: clamp(14px, 3vw, 38px);
}
.research-workspace .workspace-header {
  margin-bottom: 22px;
}
.research-workspace h1 {
  font-size: clamp(1.8rem, 4vw, 2.5rem);
  line-height: 1.2;
  margin-bottom: 6px;
}
.research-workspace h2 {
  font-size: 1.27rem;
  margin-bottom: 12px;
  letter-spacing: -0.015em;
}
.research-workspace .workspace-nav {
  display: flex;
  flex-wrap: wrap;
  gap: 8px 18px;
  margin-top: 16px;
}
.research-workspace a {
  color: rgb(var(--v-theme-on-surface));
  text-underline-offset: 4px;
}
.research-workspace .workspace-panel {
  background: rgb(var(--v-theme-surface));
  border: 1px solid
    rgba(var(--v-border-color), calc(var(--v-border-opacity) * 1.6));
  border-radius: 12px;
  padding: clamp(14px, 2vw, 23px);
  margin-bottom: 16px;
  min-width: 0;
  scroll-margin-top: 78px;
}
.research-workspace .dataset-name {
  display: grid;
  gap: 1px;
  margin-bottom: 12px;
  overflow-wrap: anywhere;
}
.research-workspace .dataset-name span,
.research-workspace .hint {
  font-size: 0.875rem;
}
.research-workspace .hint {
  margin-top: 4px;
}
.research-workspace .source-actions,
.research-workspace .button-row,
.research-workspace .export-controls,
.research-workspace .review-header {
  display: flex;
  flex-wrap: wrap;
  align-items: end;
  gap: 8px 12px;
}
.research-workspace .review-header {
  justify-content: space-between;
  align-items: start;
}
.research-workspace .source-actions .v-btn,
.research-workspace .export-controls .v-btn {
  min-height: 42px;
}
.research-workspace .control {
  display: grid;
  min-width: 0;
  gap: 5px;
  font-size: 0.9rem;
  font-weight: 550;
}
.research-workspace .research-input,
.research-workspace input[type='file'] {
  color: rgb(var(--v-theme-on-surface));
  background: rgb(var(--v-theme-surface));
  border: 1px solid rgba(var(--v-theme-on-surface), 0.55);
  border-radius: 6px;
  min-height: 42px;
  padding: 7px 9px;
  width: 100%;
  font: inherit;
}
.research-workspace .research-input:is(select) {
  appearance: auto;
}
.research-workspace .file-control {
  max-width: 100%;
}
.research-workspace input::file-selector-button {
  color: inherit;
  background: transparent;
  border: 0;
  border-right: 1px solid currentColor;
  padding-right: 8px;
  margin-right: 8px;
  cursor: pointer;
}
.research-workspace
  :is(input, select, textarea, button, a, summary, [tabindex]):focus-visible {
  outline: 2px solid rgb(var(--v-theme-on-surface));
  outline-offset: 3px;
}
.research-workspace .control-grid {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(min(100%, 220px), 1fr));
  gap: 10px 14px;
}
.research-workspace .workbench {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  align-items: start;
  gap: 0 16px;
}
.research-workspace .step-form,
.research-workspace .paste-form,
.research-workspace .study-controls {
  display: grid;
  gap: 12px;
}
.research-workspace .paste-form,
.research-workspace .study-controls,
.research-workspace .preview-table,
.research-workspace .results {
  margin-top: 15px;
}
.research-workspace .appearance {
  margin-top: 10px;
}
.research-workspace .color-input {
  width: 70px;
  padding: 4px;
}
.research-workspace fieldset {
  border: 1px solid rgba(var(--v-theme-on-surface), 0.4);
  border-radius: 6px;
  padding: 8px;
  display: grid;
  gap: 7px;
}
.research-workspace input:is([type='radio'], [type='checkbox']) {
  appearance: auto;
  vertical-align: middle;
  margin-inline-end: 4px;
}
.research-workspace .input-summary,
.research-workspace .feedback:not(:empty) {
  background: rgba(var(--v-theme-on-surface), 0.07);
  padding: 8px 12px;
  border-radius: 6px;
  overflow-wrap: anywhere;
}
.research-workspace .results {
  border-top: 1px solid rgba(var(--v-border-color), var(--v-border-opacity));
  padding-top: 12px;
}
.research-workspace .failure {
  color: rgb(var(--v-theme-error));
  font-weight: 600;
  margin-top: 8px;
}
.research-workspace summary {
  cursor: pointer;
  width: fit-content;
  padding: 4px 0;
}
.research-workspace .chart-review {
  max-width: 990px;
}
.research-workspace .feedback:not(:empty) {
  position: sticky;
  bottom: 8px;
  z-index: 2;
  background: rgb(var(--v-theme-surface));
  border: 1px solid rgba(var(--v-theme-on-surface), 0.35);
  width: fit-content;
  font-size: 0.9rem;
  box-shadow: 0 4px 16px #0002;
}
@media (max-width: 800px) {
  .research-workspace .workbench {
    grid-template-columns: minmax(0, 1fr);
  }
}
</style>
