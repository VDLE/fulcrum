import { strToU8, zipSync } from 'fflate'
import Papa from 'papaparse'

export const BROWSER_MEASUREMENTS = {
  'Mouse Movement': ['x', 'y'],
  'Mouse Clicks': ['x', 'y'],
  'Mouse Scrolls': ['x', 'y'],
  'Keyboard Inputs': ['keys'],
}

export function createBrowserTrial(measurements, start = performance.now()) {
  const rows = Object.fromEntries(measurements.map(name => [name, []]))
  const startedAt = new Date().toISOString().slice(0, 19).replace('T', ' ')
  return {
    rows,
    startedAt,
    elapsed(now = performance.now()) {
      return (now - start) / 1000
    },
    record(name, values, now = performance.now(), wallTime = new Date()) {
      if (!Object.hasOwn(rows, name)) return
      rows[name].push([
        wallTime.toISOString().slice(11, 19),
        ((now - start) / 1000).toFixed(3),
        ...values,
      ])
    },
  }
}

export function browserTrackingZip(trials) {
  const entries = {}
  trials.forEach((trial, index) => {
    const folder = `browser_trial_${index + 1}/`
    entries[folder] = new Uint8Array()
    for (const [name, rows] of Object.entries(trial.rows)) {
      const csv = Papa.unparse({
        fields: ['Time', 'running_time', ...BROWSER_MEASUREMENTS[name]],
        data: rows,
      })
      entries[folder + name + '.csv'] = strToU8(csv)
    }
  })
  return zipSync(entries)
}
