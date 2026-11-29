const required = [
  'participant_id',
  'condition',
  'item_number',
  'position_1_to_7',
]

export const dimensions = ['Pragmatic', 'Hedonic']
export const items = [
  ['obstructive', 'supportive'],
  ['complicated', 'easy'],
  ['inefficient', 'efficient'],
  ['confusing', 'clear'],
  ['boring', 'exciting'],
  ['not interesting', 'interesting'],
  ['conventional', 'inventive'],
  ['usual', 'leading edge'],
]

export function readUeqs(dataset) {
  const columns = Object.fromEntries(
    dataset.fields.map(field => [field.title, field.index]),
  )
  if (!required.every(key => Object.hasOwn(columns, key))) return null

  const participants = new Map()
  const conditions = new Map()
  const responses = new Map()
  for (const [index, row] of dataset.rows.entries()) {
    const id = row[columns.participant_id]
    const condition = row[columns.condition]
    const item = Number(row[columns.item_number]) - 1
    if (!id || !condition || !Number.isInteger(item) || !items[item]) {
      throw new Error(
        `Data row ${index + 1} needs a participant ID, condition, and item number from 1 to 8.`,
      )
    }
    const [left, right] = items[item]
    const dimension = dimensions[Math.floor(item / 4)]
    if (
      (row[columns.left_anchor] &&
        row[columns.left_anchor].toLowerCase() !== left) ||
      (row[columns.right_anchor] &&
        row[columns.right_anchor].toLowerCase() !== right) ||
      (row[columns.dimension] &&
        row[columns.dimension].toLowerCase() !== dimension.toLowerCase())
    ) {
      throw new Error(
        `Data row ${index + 1} does not match UEQ-S item ${item + 1}'s anchors or dimension.`,
      )
    }
    if (!participants.has(id)) participants.set(id, row[columns.label] || id)
    if (!conditions.has(condition)) conditions.set(condition, new Set())
    conditions.get(condition).add(id)
    const key = responseKey(condition, id, item)
    if (responses.has(key)) {
      throw new Error(
        `Data row ${index + 1} repeats a participant, condition, and item.`,
      )
    }
    responses.set(key, index)
  }
  const labelCounts = new Map()
  for (const label of participants.values()) {
    labelCounts.set(label, (labelCounts.get(label) ?? 0) + 1)
  }
  for (const [id, label] of participants) {
    if (labelCounts.get(label) > 1) participants.set(id, id)
  }
  return { columns, participants, conditions, responses }
}

export function responseKey(condition, id, item) {
  return JSON.stringify([condition, id, item])
}

export function validResponse(raw) {
  return /^[1-7]$/.test(raw)
}

export function scoreDimension(responses, dimension) {
  const answers = responses.slice(dimension * 4, dimension * 4 + 4)
  if (answers.length !== 4 || !answers.every(validResponse)) return null
  return answers.reduce((total, raw) => total + Number(raw) - 4, 0) / 4
}
