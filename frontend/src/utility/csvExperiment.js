import { group, mean } from 'd3'
import { numericCell } from './statsChart.js'

export const experimentFields = [
  {
    key: 'participant',
    title: 'Participant ID',
    aliases: ['participant id', 'participant code', 'participant'],
  },
  {
    key: 'duration',
    title: 'Completion time',
    aliases: [
      'duration s',
      'duration ms',
      'duration seconds',
      'duration milliseconds',
      'completion time s',
      'completion time ms',
      'completion time seconds',
      'completion time milliseconds',
      'time seconds',
      'time ms',
      'duration',
      'completion time',
    ],
    numeric: true,
  },
  { key: 'task', title: 'Task', aliases: ['task', 'task name'] },
  {
    key: 'condition',
    title: 'Condition',
    aliases: ['condition', 'condition name'],
  },
  {
    key: 'order',
    title: 'Trial order',
    aliases: [
      'trial order',
      'trial number',
      'attempt',
      'attempt number',
      'trial index',
    ],
    numeric: true,
  },
  {
    key: 'mouse',
    title: 'Mouse distance (px)',
    aliases: [
      'mouse distance px',
      'mouse distance',
      'mouse movement distance px',
    ],
    numeric: true,
  },
  {
    key: 'keys',
    title: 'Key presses',
    aliases: ['key presses', 'keypresses', 'total keypresses'],
    numeric: true,
  },
]

const normalize = title =>
  title
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()

export function detectExperimentFields(fields) {
  return Object.fromEntries(
    experimentFields.map(({ key, aliases, numeric }) => [
      key,
      fields.find(
        field =>
          (!numeric || field.numeric) &&
          aliases.includes(normalize(field.title)),
      )?.index ?? null,
    ]),
  )
}

export function durationUnit(field) {
  return / (ms|milliseconds)$/.test(normalize(field?.title ?? '')) ? 'ms' : 's'
}

export function experimentTrials(rows, mapping, unit, fileOrder) {
  const ordinals = new Map()
  return rows.flatMap(row => {
    const participant = row[mapping.participant]
    if (!participant) return []
    const ordinal = (ordinals.get(participant) ?? 0) + 1
    ordinals.set(participant, ordinal)
    const number = key => {
      const value = numericCell(row[mapping[key]])
      return value !== null && value >= 0 ? value : null
    }
    const duration = number('duration')
    return [
      {
        participant,
        duration:
          duration === null ? null : duration / (unit === 'ms' ? 1000 : 1),
        task: row[mapping.task] || null,
        condition: row[mapping.condition] || null,
        order: fileOrder ? ordinal : number('order'),
        mouse: number('mouse'),
        keys: number('keys'),
      },
    ]
  })
}

export function experimentAverages(trials, by, metric) {
  return [
    ...group(
      trials.filter(trial => trial[by] !== null && trial[metric] !== null),
      trial => trial[by],
    ),
  ].map(([x, members]) => ({
    x,
    y: mean(members, trial => trial[metric]),
    count: members.length,
  }))
}
