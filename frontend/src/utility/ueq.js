const required = [
  'participant_id',
  'condition',
  'item_number',
  'position_1_to_7',
]

const short = {
  name: 'UEQ-S',
  items: [
    ['obstructive', 'supportive'],
    ['complicated', 'easy'],
    ['inefficient', 'efficient'],
    ['confusing', 'clear'],
    ['boring', 'exciting'],
    ['not interesting', 'interesting'],
    ['conventional', 'inventive'],
    ['usual', 'leading edge'],
  ],
  scales: {
    Pragmatic: [1, 2, 3, 4],
    Hedonic: [5, 6, 7, 8],
  },
  aggregates: { Overall: ['Pragmatic', 'Hedonic'] },
  reverse: new Set(),
}

const full = {
  name: 'UEQ',
  items: [
    ['annoying', 'enjoyable'],
    ['not understandable', 'understandable'],
    ['creative', 'dull'],
    ['easy to learn', 'difficult to learn'],
    ['valuable', 'inferior'],
    ['boring', 'exciting'],
    ['not interesting', 'interesting'],
    ['unpredictable', 'predictable'],
    ['fast', 'slow'],
    ['inventive', 'conventional'],
    ['obstructive', 'supportive'],
    ['good', 'bad'],
    ['complicated', 'easy'],
    ['unlikable', 'pleasing'],
    ['usual', 'leading edge'],
    ['unpleasant', 'pleasant'],
    ['secure', 'not secure'],
    ['motivating', 'demotivating'],
    ['meets expectations', 'does not meet expectations'],
    ['inefficient', 'efficient'],
    ['clear', 'confusing'],
    ['impractical', 'practical'],
    ['organized', 'cluttered'],
    ['attractive', 'unattractive'],
    ['friendly', 'unfriendly'],
    ['conservative', 'innovative'],
  ],
  scales: {
    Attractiveness: [1, 12, 14, 16, 24, 25],
    Perspicuity: [2, 4, 13, 21],
    Efficiency: [9, 20, 22, 23],
    Dependability: [8, 11, 17, 19],
    Stimulation: [5, 6, 7, 18],
    Novelty: [3, 10, 15, 26],
  },
  aggregates: {
    Pragmatic: ['Perspicuity', 'Efficiency', 'Dependability'],
    Hedonic: ['Stimulation', 'Novelty'],
  },
  reverse: new Set([3, 4, 5, 9, 10, 12, 17, 18, 19, 21, 23, 24, 25]),
}

export const ueqItemHeaders = full.items.map((_, index) => String(index + 1))

export function dimensionForItem(instrument, item) {
  return Object.keys(instrument.scales).find(scale =>
    instrument.scales[scale].includes(item + 1),
  )
}

export function readQuestionnaire(dataset) {
  const columns = Object.fromEntries(
    dataset.fields.map(field => [field.title, field.index]),
  )
  const long = required.every(key => Object.hasOwn(columns, key))
  const wide =
    !long && ueqItemHeaders.every(header => Object.hasOwn(columns, header))
  if (!long && !wide) return null

  const participantId = row => row[columns.participant_id]
  const conditionName = row => row[columns.condition]
  const explicit = new Set(
    dataset.rows
      .map(row => row[columns.questionnaire]?.toUpperCase())
      .map(name => (name === 'UEQS' ? 'UEQ-S' : name))
      .filter(Boolean),
  )
  if (
    long &&
    (explicit.size > 1 ||
      [...explicit].some(name => !['UEQ', 'UEQ-S'].includes(name)))
  ) {
    throw new Error(
      'Use one questionnaire version per CSV. Set questionnaire to UEQ or UEQ-S.',
    )
  }
  const instrument =
    wide ||
    explicit.has('UEQ') ||
    (!explicit.size &&
      dataset.rows.some(row => Number(row[columns.item_number]) > 8))
      ? full
      : short

  const participants = new Map()
  const conditions = new Map()
  const responses = new Map()
  for (const [index, row] of dataset.rows.entries()) {
    const id =
      participantId(row) ||
      (wide && !Object.hasOwn(columns, 'participant_id')
        ? String(index + 1)
        : '')
    const condition =
      conditionName(row) ||
      (wide && !Object.hasOwn(columns, 'condition') ? 'Imported responses' : '')
    if (!id || !condition) {
      throw new Error(
        `Data row ${index + 1} needs a participant ID and condition.`,
      )
    }
    if (!participants.has(id)) participants.set(id, row[columns.label] || id)
    if (!conditions.has(condition)) conditions.set(condition, new Set())
    conditions.get(condition).add(id)

    if (wide) {
      const key = responseKey(condition, id)
      if (responses.has(key))
        throw new Error(
          `Data row ${index + 1} repeats a participant and condition.`,
        )
      responses.set(key, index)
      continue
    }

    const item = Number(row[columns.item_number]) - 1
    if (!Number.isInteger(item) || !instrument.items[item]) {
      throw new Error(
        `Data row ${index + 1} needs a ${instrument.name} item number from 1 to ${instrument.items.length}.`,
      )
    }
    const [left, right] = instrument.items[item]
    const dimension = dimensionForItem(instrument, item)
    if (
      (row[columns.left_anchor] &&
        row[columns.left_anchor].toLowerCase() !== left) ||
      (row[columns.right_anchor] &&
        row[columns.right_anchor].toLowerCase() !== right) ||
      (row[columns.dimension] &&
        row[columns.dimension].toLowerCase() !== dimension.toLowerCase())
    ) {
      throw new Error(
        `Data row ${index + 1} does not match ${instrument.name} item ${item + 1}'s anchors or scale.`,
      )
    }
    const key = responseKey(condition, id, item)
    if (responses.has(key))
      throw new Error(
        `Data row ${index + 1} repeats a participant, condition, and item.`,
      )
    responses.set(key, index)
  }
  const labelCounts = new Map()
  for (const label of participants.values()) {
    labelCounts.set(label, (labelCounts.get(label) ?? 0) + 1)
  }
  for (const [id, label] of participants) {
    if (labelCounts.get(label) > 1) participants.set(id, id)
  }
  return { columns, participants, conditions, responses, instrument, wide }
}

function responseKey(condition, id, item) {
  return JSON.stringify([condition, id, item])
}

export function responseCell(questionnaire, condition, id, item) {
  const { columns, responses, wide } = questionnaire
  return [
    responses.get(responseKey(condition, id, wide ? undefined : item)),
    wide ? columns[String(item + 1)] : columns.position_1_to_7,
  ]
}

export function validResponse(raw) {
  return /^[1-7]$/.test(raw)
}

export function scoreResponse(instrument, item, raw) {
  if (!validResponse(raw)) return null
  const centered = Number(raw) - 4
  return instrument.reverse.has(item + 1) ? -centered : centered
}

export function scoreScales(instrument, responses) {
  const scores = {}
  for (const [scale, items] of Object.entries(instrument.scales)) {
    const available = items
      .map(item => scoreResponse(instrument, item - 1, responses[item - 1]))
      .filter(value => value !== null)
    scores[scale] =
      available.length &&
      (instrument === full || available.length === items.length)
        ? available.reduce((total, value) => total + value, 0) /
          available.length
        : null
  }
  for (const [scale, members] of Object.entries(instrument.aggregates)) {
    scores[scale] = members.every(member => scores[member] !== null)
      ? members.reduce((total, member) => total + scores[member], 0) /
        members.length
      : null
  }
  return scores
}

export function questionnaireForm(type, title) {
  const instrument = type === 'ueq' ? full : short
  return {
    title,
    description:
      'For each pair, choose the position that best describes your experience.',
    elements: instrument.items.map(([left, right], index) => ({
      type: 'rating',
      name: String(index + 1),
      title: `${left} – ${right}`,
      minRateDescription: left,
      maxRateDescription: right,
      rateMin: 1,
      rateMax: 7,
      isRequired: true,
    })),
  }
}
