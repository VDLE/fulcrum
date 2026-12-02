import chartCode from './python/chart.py?raw'
import statisticsCode from './python/statistics.py?raw'

// Encode the JSON as a quoted Python string before embedding it. Dataset names
// and labels containing quotes or newlines stay data inside the generated file.
function embeddedData(name, data) {
  return `${name} = json.loads(${JSON.stringify(JSON.stringify(data))})`
}

export function chartPythonScript(chart) {
  return [
    '# Recreate a Fulcrum chart. Install the dependency with: python -m pip install matplotlib',
    'import json',
    embeddedData('CHART', chart),
    chartCode,
  ].join('\n\n')
}

export function statisticsPythonScript(analysis, methods) {
  return [
    '# Recompute a Fulcrum analysis. For comparison tests: python -m pip install scipy',
    'import json',
    embeddedData('ANALYSIS', analysis),
    methods,
    statisticsCode,
  ].join('\n\n')
}
