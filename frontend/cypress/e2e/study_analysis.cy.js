function selectExperiment(name) {
  cy.get('.study-picker .v-field').click()
  cy.contains('[role="option"]', name).click()
}

describe('Study analysis', () => {
  beforeEach(() => {
    cy.intercept('GET', '/api/accounts/get_user_profile_info', {
      email: 'researcher@example.test',
    })
    cy.intercept('GET', '/api/get_study_data', [
      ['11/01/2026', 42, 'Keyboard experiment', 'Trial timings'],
      ['11/02/2026', 43, 'Mouse experiment', 'No completed trials yet'],
    ]).as('studies')
    cy.intercept('POST', '/api/stats/describe', {
      summaries: [
        {
          n: 2,
          mean: 4,
          median: 4,
          mode: [],
          min: 3,
          max: 5,
          range: 2,
          variance: 2,
          std: 1.414,
          q1: 3.5,
          q3: 4.5,
          iqr: 1,
        },
      ],
      comparison: null,
    }).as('stats')
    cy.intercept('POST', '/api/load_study', { studyFlow: [] })
    cy.intercept('GET', '/api/analytics/42/learning-curve', { body: [] })
    cy.intercept('GET', '/api/analytics/42/task-performance', { body: [] })
    cy.intercept('GET', '/api/analytics/42/participants*', { data: [] })
    cy.intercept('GET', '/api/analytics/42/analysis-dataset', {
      body: {
        name: 'Keyboard experiment',
        headers: ['Participant code', 'Condition', 'Duration (s)'],
        rows: [
          ['P-1', 'Baseline', 3],
          ['P-2', 'Baseline', 5],
        ],
      },
    }).as('dataset')
    cy.intercept('GET', '/api/analytics/43/analysis-dataset', {
      body: {
        name: 'Mouse experiment',
        headers: ['Duration (s)'],
        rows: [],
      },
    }).as('emptyDataset')
  })

  it('uses the study dataset for analysis and charts and keeps it if another load fails', () => {
    cy.visit('/stats')
    cy.contains('button', 'Use study data').click()
    cy.wait('@studies')
    selectExperiment('Keyboard experiment')
    cy.wait('@dataset')
    cy.contains('strong', 'Keyboard experiment').should('be.visible')
    cy.contains('label', 'Numeric measurement')
      .find('select')
      .select('Duration (s)')
    cy.contains('label', /^Analysis/)
      .find('select')
      .select('Descriptive statistics')
    cy.contains('button', 'Run analysis').click()
    cy.wait('@stats')
    cy.contains('h3', 'Descriptive statistics results').should('be.visible')
    cy.contains('button', 'Use suggested histogram').click()
    cy.contains('button', 'Generate chart').click()
    cy.get('svg[role="img"]').should('be.visible')
    cy.contains('h3', 'Descriptive statistics results').should('exist')
    cy.get('@dataset.all').should('have.length', 1)

    selectExperiment('Mouse experiment')
    cy.wait('@emptyDataset')
    cy.contains('This study has no trials').should('be.visible')
    cy.contains('strong', 'Keyboard experiment').should('be.visible')
  })

  it('redirects the legacy page to the study picker without horizontal overflow', () => {
    cy.viewport(360, 800)
    cy.visit('/DataAnalytics')
    cy.wait('@studies')
    cy.location('pathname').should('eq', '/stats')
    cy.contains('h1', 'Research workspace').should('be.visible')
    selectExperiment('Keyboard experiment')
    cy.wait('@dataset')
    cy.contains('strong', 'Keyboard experiment').should('be.visible')
    cy.contains('button', 'Generate chart').should('be.disabled')
    cy.document().its('documentElement.scrollWidth').should('be.lte', 360)
  })
})
