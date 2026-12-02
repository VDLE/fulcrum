// Brooke (1996), SUS: A quick and dirty usability scale.
// https://hci-studies.org/methods-and-measures/downloads/SUS_Brooke1996.pdf
const susStatements = [
  'I think that I would like to use this system frequently',
  'I found the system unnecessarily complex',
  'I thought the system was easy to use',
  'I think that I would need the support of a technical person to be able to use this system',
  'I found the various functions in this system were well integrated',
  'I thought there was too much inconsistency in this system',
  'I would imagine that most people would learn to use this system very quickly',
  'I found the system very cumbersome to use',
  'I felt very confident using the system',
  'I needed to learn a lot of things before I could get going with this system',
]

export const surveyNames = {
  ueqs: 'UEQ-S',
  ueq: 'UEQ',
  sus: 'SUS',
  likert: 'Likert',
}
export const agreement = [
  'Strongly disagree',
  'Disagree',
  'Neither agree nor disagree',
  'Agree',
  'Strongly agree',
]

export function ratingForm(block) {
  const sus = block.format === 'sus'
  const statements = sus
    ? susStatements
    : block.likertItems.map(item => item.text)
  return {
    title: block.title,
    description: sus
      ? 'Choose how much you agree with each statement. If you cannot answer an item, choose 3.'
      : 'Choose how much you agree with each statement.',
    elements: statements.map((title, index) => ({
      type: 'rating',
      name: String(index + 1),
      title,
      ...(sus
        ? {
            rateMin: 1,
            rateMax: 5,
            minRateDescription: agreement[0],
            maxRateDescription: agreement[4],
          }
        : {
            rateValues: agreement.map((label, index) => ({
              value: index + 1,
              text: label,
            })),
          }),
      isRequired: true,
    })),
  }
}

export function scoreSus(answers) {
  if (answers.length !== 10 || !answers.every(validRating)) return null
  // Each item contributes 0–4. Alternating polarity aligns the ten items
  // before converting the sum to the standard 0–100 SUS scale.
  return (
    2.5 *
    answers.reduce(
      (sum, answer, index) => sum + (index % 2 === 0 ? answer - 1 : 5 - answer),
      0,
    )
  )
}

const validRating = value => Number.isInteger(value) && value >= 1 && value <= 5

function ordinalMedian(counts, total) {
  let cumulative = 0
  let lower
  for (const [index, count] of counts.entries()) {
    cumulative += count
    if (lower === undefined && cumulative >= Math.ceil(total / 2))
      lower = index + 1
    if (cumulative >= Math.floor(total / 2) + 1)
      return lower === index + 1 ? String(lower) : `${lower}–${index + 1}`
  }
}

// The export carries each condition's item definitions. Keep blocks separate
// so different Likert questionnaires cannot accidentally share a composite.
export function readRatingQuestionnaire(dataset) {
  const columns = Object.fromEntries(
    dataset.fields.map(({ title, index }) => [title.toLowerCase(), index]),
  )
  const format = dataset.rows[0]?.[columns.questionnaire]?.toLowerCase()
  if (!['sus', 'likert'].includes(format)) return null
  const required = [
    'participant_id',
    'condition',
    'questionnaire',
    'item_number',
    'position_1_to_5',
  ]
  if (format === 'likert')
    required.push('item_text', 'reverse_scored', 'composite')
  if (required.some(key => columns[key] === undefined))
    throw new Error(
      `${surveyNames[format]} responses are missing required columns.`,
    )

  const groups = new Map()
  const participants = new Set()
  for (const row of dataset.rows) {
    const cell = name => row[columns[name]]
    const participant = cell('participant_id')
    const condition = cell('condition')
    const number = Number(cell('item_number'))
    const response =
      cell('position_1_to_5') === '' ? null : Number(cell('position_1_to_5'))
    if (
      !participant ||
      !condition ||
      cell('questionnaire').toLowerCase() !== format ||
      !Number.isInteger(number) ||
      number < 1 ||
      number > (format === 'sus' ? 10 : 50) ||
      (response !== null && !validRating(response))
    )
      throw new Error(
        'Each response needs a participant, condition, valid item number, and a rating from 1 to 5 or a blank.',
      )

    let group = groups.get(condition)
    const composite = format === 'likert' && cell('composite') === '1'
    if (!group) {
      group = { composite, items: new Map(), participants: new Map() }
      groups.set(condition, group)
    }
    const reverse = format === 'likert' && cell('reverse_scored') === '1'
    const title =
      format === 'sus' ? susStatements[number - 1] : cell('item_text')
    const item = group.items.get(number)
    if (
      !title ||
      group.composite !== composite ||
      (item && (item.title !== title || item.reverse !== reverse))
    )
      throw new Error(
        'Item definitions and scoring settings must match within a condition.',
      )
    if (
      format === 'likert' &&
      ['reverse_scored', 'composite'].some(
        key => !['0', '1'].includes(cell(key)),
      )
    )
      throw new Error('Likert scoring flags must be 0 or 1.')
    if (!item)
      group.items.set(number, {
        number,
        title,
        reverse,
        counts: [0, 0, 0, 0, 0],
      })
    if (!group.participants.has(participant))
      group.participants.set(participant, new Map())
    const answers = group.participants.get(participant)
    if (answers.has(number))
      throw new Error(
        'A participant has duplicate responses for an item in a condition.',
      )
    answers.set(number, response)
    if (response !== null) group.items.get(number).counts[response - 1]++
    participants.add(participant)
  }

  const conditions = new Map()
  for (const [condition, group] of groups) {
    const items = [...group.items.values()].sort((a, b) => a.number - b.number)
    if (
      format === 'likert' &&
      items.some((item, index) => item.number !== index + 1)
    )
      throw new Error(
        'Likert item numbers must start at 1 and be consecutive within each condition.',
      )
    if (group.composite && items.length < 2)
      throw new Error('A Likert composite requires at least two statements.')

    const scores = []
    for (const [participant, answers] of group.participants) {
      const values = items.map(item => answers.get(item.number))
      // Missing responses remain visible in item counts but never enter a composite.
      const complete = values.every(validRating)
      const score =
        format === 'sus'
          ? scoreSus(values)
          : group.composite && complete
            ? values.reduce(
                (sum, value, index) =>
                  sum + (items[index].reverse ? 6 - value : value),
                0,
              ) / items.length
            : null
      scores.push({ participant, score })
    }
    conditions.set(condition, {
      composite: group.composite,
      scores,
      items: items.map(item => {
        const total = item.counts.reduce((sum, count) => sum + count, 0)
        return { ...item, total, median: ordinalMedian(item.counts, total) }
      }),
    })
  }
  return {
    format,
    instrument: { name: surveyNames[format] },
    participants,
    conditions,
  }
}
