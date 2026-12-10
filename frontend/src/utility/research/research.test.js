import { describe, expect, it } from 'vitest'
import { unzipSync, strFromU8 } from 'fflate'
import { csvText, datasetRows, readCsv } from './dataset'
import {
  analysisDefaults,
  initialSelection,
  prepareAnalysis,
  wideRows,
} from './analysis'
import { chartDefaults, createResearchChart } from './chart'
import { readProject, resultRecord, writeProject } from './project'
import { chartPackage, resultCsv } from './export'

const tidy =
  'participant_id,condition,score,x\n002,A,1,1\n001,B,8,2\n001,A,2,3\n002,B,4,2\n003,A,3,4\n004,C,10,3'
const data = readCsv(tidy, 'Study')
const paired = {
  ...initialSelection(data),
  test: 'paired',
  outcome: 2,
  group: 1,
  first: 'A',
  second: 'B',
}

describe('research CSV and participant matching', () => {
  it('keeps identifiers, whitespace, multiline fields, and empty observations', () => {
    const raw =
      '\uFEFFid,condition,score\r\n001," A, ""quoted""\r\nline",1.0\r\n002,NA,\r\n'
    const source = readCsv(raw, 'original.csv')
    expect(source.rows).toEqual([
      ['001', ' A, "quoted"\r\nline', '1.0'],
      ['002', 'NA', ''],
    ])
    expect(readCsv(csvText(datasetRows(source)), source.name)).toEqual(source)
    const single = readCsv('y\n1\n""', 'single')
    expect(readCsv(csvText(datasetRows(single)), single.name)).toEqual(single)
  })

  it.each(['ID, ID\n1,2', 'ID,n\n1', 'ID,n\n"1,2', 'x,y\n1,2,3', 'x,y'])(
    'rejects malformed tables %j',
    raw => {
      expect(() => readCsv(raw, 'broken')).toThrow()
    },
  )

  it('matches long pairs by participant and preserves unmatched values in wide CSV', () => {
    expect(prepareAnalysis(data, paired)).toMatchObject({
      labels: ['A', 'B'],
      pairs: [
        [1, 4],
        [2, 8],
      ],
      missing: 1,
      other: 1,
    })
    expect(wideRows(data, paired)).toEqual([
      ['participant_id', 'score [A]', 'score [B]'],
      ['002', '1', '4'],
      ['001', '2', '8'],
      ['003', '3', ''],
    ])
    expect(data.rows).toHaveLength(6)
  })

  it('rejects duplicate pairs, missing IDs, and repeated IDs in independent tests', () => {
    expect(() =>
      prepareAnalysis(readCsv(tidy + '\n002,A,,5', 'Duplicate'), paired),
    ).toThrow(/multiple rows/)
    expect(() =>
      prepareAnalysis(readCsv(tidy + '\n,B,2,5', 'Missing ID'), paired),
    ).toThrow(/without a participant ID/)
    expect(() =>
      prepareAnalysis(data, { ...paired, test: 'independent' }),
    ).toThrow(/one observation per participant/)
  })

  it('uses row alignment for wide pairs and reports incomplete pairs', () => {
    const wide = readCsv(
      'participant_id,before,after\n001,1,8\n002,2,5\n003,3,',
      'wide',
    )
    const selection = {
      ...initialSelection(wide),
      test: 'paired',
      layout: 'wide',
      outcome: 1,
      secondOutcome: 2,
    }
    expect(prepareAnalysis(wide, selection)).toMatchObject({
      pairs: [
        [1, 8],
        [2, 5],
      ],
      missing: 1,
    })
  })

  it('requires compatible variables and sufficient observations', () => {
    const mixed = readCsv('score,condition\n1,A\ninvalid,B', 'mixed')
    expect(() =>
      prepareAnalysis(mixed, {
        ...analysisDefaults,
        test: 'descriptive',
        outcome: 0,
      }),
    ).toThrow(/numeric measurement/)
    expect(() =>
      prepareAnalysis(data, {
        ...analysisDefaults,
        test: 'anova',
        outcome: 2,
        group: 1,
      }),
    ).toThrow(/at least 2 numeric values/)
  })
})

describe('chart and project reproducibility', () => {
  const box = {
    ...chartDefaults,
    type: 'box',
    comparison: true,
    title: 'Tests 🧪',
    xLabel: 'Condition',
    color: '#123456',
  }

  it('reuses matched samples in a suggested box plot and includes the corresponding CSV', () => {
    const model = createResearchChart(data, paired, box)
    expect(model.series[0]).toMatchObject({
      color: '#123456',
      points: [
        { x: 'A', count: 2, median: 1.5 },
        { x: 'B', count: 2, median: 6 },
      ],
    })
    const files = unzipSync(chartPackage(model, data))
    expect(strFromU8(files['chart-data.csv'])).toBe(
      'condition,score\r\nA,1\r\nA,2\r\nB,4\r\nB,8',
    )
    expect(strFromU8(files['dataset.csv'])).toContain('002,A,1,1')
  })

  it('uses common histogram edges and preserves grouping for line and scatter plots', () => {
    const histogram = createResearchChart(data, paired, {
      ...chartDefaults,
      type: 'histogram',
    })
    expect(
      histogram.series.map(series =>
        series.points.reduce((n, point) => n + point.y, 0),
      ),
    ).toEqual([3, 2, 1])
    expect(histogram.series[1].points.map(point => point.high)).toEqual(
      histogram.binEdges.slice(1),
    )
    for (const type of ['scatter', 'line']) {
      const model = createResearchChart(data, paired, {
        ...chartDefaults,
        type,
        x: 3,
      })
      expect(model.series.map(series => series.label)).toEqual(['A', 'B', 'C'])
      expect(model.series[1].points).toHaveLength(type === 'line' ? 1 : 2)
    }
  })

  it('round-trips project settings, generated chart, group sizes and exclusions', () => {
    const input = prepareAnalysis(data, paired)
    const summary = (mean, min, max) => ({
      n: 2,
      mean,
      median: mean,
      mode: [],
      std: 1,
      min,
      max,
    })
    const response = {
      summaries: [summary(1.5, 1, 2), summary(6, 4, 8)],
      comparison: { t_stat: -3, p_value: 0.2, df: 1 },
    }
    const result = resultRecord(data, paired, input, response)
    const raw = writeProject(data, paired, box, result, true)
    expect(readProject(raw)).toEqual({
      dataset: data,
      selection: paired,
      chart: box,
      result,
      model: createResearchChart(data, paired, box),
    })
    expect(resultCsv(result)).toContain('0.2')
    expect(() =>
      readProject(raw.replace('"version":1', '"version":42')),
    ).toThrow(/schema version 1/)
    expect(() =>
      readProject(raw.replace('"outcome":2', '"outcome":42')),
    ).toThrow(/invalid variable/)
  })

  it('migrates the previous dataset JSON export and preserves text identifiers', () => {
    const migrated = readProject(
      JSON.stringify({
        name: 'old',
        fields: [
          { name: 'id', type: 'text' },
          { name: 'seconds', type: 'number' },
        ],
        rows: [
          ['001', 1.5],
          ['002', null],
        ],
      }),
    )
    expect(migrated.dataset.rows).toEqual([
      ['001', '1.5'],
      ['002', ''],
    ])
  })
})
