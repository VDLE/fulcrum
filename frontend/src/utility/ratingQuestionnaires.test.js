import { Model } from 'survey-core'
import { describe, expect, it } from 'vitest'
import {
  ratingForm,
  readRatingQuestionnaire,
  scoreSus,
} from './ratingQuestionnaires'

const headers = [
  'participant_id',
  'condition',
  'questionnaire',
  'item_number',
  'position_1_to_5',
]

function questionnaire(columns, rows) {
  return readRatingQuestionnaire({
    fields: columns.map((title, index) => ({ title, index })),
    rows: rows.map(row => row.map(String)),
  })
}

describe('rating questionnaires', () => {
  it('builds required SUS and Likert forms with integer responses on a 1–5 scale', () => {
    for (const [format, count] of [
      ['sus', 10],
      ['likert', 1],
    ]) {
      const model = new Model(
        ratingForm({
          format,
          title: 'Survey',
          likertItems: [{ text: 'It was clear.', reverse: false }],
        }),
      )
      const questions = model.getAllQuestions()
      expect(questions).toHaveLength(count)
      expect(questions.every(question => question.isRequired)).toBe(true)
      expect(
        questions[0].visibleRateValues.map(choice => choice.value),
      ).toEqual([1, 2, 3, 4, 5])
    }
  })

  it('scores the SUS range, midpoint, and Brooke’s published example', () => {
    expect(scoreSus([1, 5, 1, 5, 1, 5, 1, 5, 1, 5])).toBe(0)
    expect(scoreSus(Array(10).fill(3))).toBe(50)
    expect(scoreSus([5, 1, 5, 1, 5, 1, 5, 1, 5, 1])).toBe(100)
    expect(scoreSus([5, 4, 2, 1, 2, 3, 2, 4, 5, 2])).toBe(55)
  })

  it('excludes incomplete SUS responses', () => {
    const rows = Array.from({ length: 9 }, (_, i) => [
      'P-1',
      'Control',
      'SUS',
      i + 1,
      3,
    ])
    expect(
      questionnaire(headers, rows).conditions.get('Control').scores,
    ).toEqual([{ participant: 'P-1', score: null }])
  })

  it('keeps raw counts while reverse-scoring complete Likert composites by condition', () => {
    const columns = [...headers, 'item_text', 'reverse_scored', 'composite']
    const rows = [
      ['P-1', 'Control', 'Likert', 1, 5, 'It was clear.', 0, 1],
      ['P-1', 'Control', 'Likert', 2, 2, 'It was confusing.', 1, 1],
      ['P-2', 'Control', 'Likert', 1, 1, 'It was clear.', 0, 1],
      ['P-2', 'Control', 'Likert', 2, '', 'It was confusing.', 1, 1],
      ['P-1', 'Variant', 'Likert', 1, 4, 'I liked the colors.', 0, 0],
    ]
    const { conditions } = questionnaire(columns, rows)
    const control = conditions.get('Control')
    expect(control.items[0]).toMatchObject({
      counts: [1, 0, 0, 0, 1],
      median: '1–5',
    })
    expect(control.items[1]).toMatchObject({
      counts: [0, 1, 0, 0, 0],
      total: 1,
    })
    expect(control.scores).toEqual([
      { participant: 'P-1', score: 4.5 },
      { participant: 'P-2', score: null },
    ])
    expect(conditions.get('Variant').scores[0].score).toBeNull()
    expect(() => questionnaire(columns, [...rows, rows[0]])).toThrow(
      /duplicate/,
    )
  })
})
