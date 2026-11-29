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

  it('loads a study from the engine and keeps it when switching workspaces', () => {
    cy.visit('/stats')
    cy.contains('button', 'Use study data').click()
    cy.wait('@studies')
    selectExperiment('Keyboard experiment')
    cy.wait('@dataset')
    cy.contains('h2', 'Preview Keyboard experiment').should('be.visible')
    cy.contains('button', 'Download analysis CSV').should('be.visible')
    cy.contains('button', 'Import dataset').click()
    cy.contains('h2', 'Keyboard experiment').should('be.visible')
    cy.contains('button', 'Download analysis CSV').should('be.visible')
    cy.contains('button', 'Calculate').click()
    cy.wait('@stats')
    cy.contains('h2', 'Descriptive statistics').should('be.visible')

    cy.get('a[aria-label="Chart Engine"]').click()
    cy.contains('h1', 'Chart Display Engine').should('be.visible')
    cy.get('section[aria-labelledby="study-overview"]').within(() => {
      cy.contains('h2', 'Experiment overview').should('be.visible')
      cy.contains('Custom Formula').should('be.visible')
      cy.contains('Learning Curve').should('be.visible')
      cy.contains('Task Performance').should('be.visible')
    })
    cy.contains('h2', 'Keyboard experiment').should('be.visible')
    cy.contains('button', 'Generate chart').click()
    cy.get('canvas[role="img"]').should('be.visible')

    cy.get('a[aria-label="Stats Engine"]').click()
    cy.contains('button', 'Calculate').should('be.visible')
    cy.get('@dataset.all').should('have.length', 1)

    selectExperiment('Mouse experiment')
    cy.wait('@emptyDataset')
    cy.contains('This study has no trials').should('be.visible')
    cy.contains('button', 'Calculate').should('not.exist')
  })

  it('redirects the legacy page to the inline picker without horizontal overflow', () => {
    cy.viewport(360, 800)
    cy.visit('/DataAnalytics')
    cy.wait('@studies')
    cy.location('pathname').should('eq', '/stats')
    cy.contains('h1', 'Chart Display Engine').should('be.visible')
    selectExperiment('Keyboard experiment')
    cy.wait('@dataset')
    cy.contains('h2', 'Preview Keyboard experiment').should('be.visible')
    cy.contains('button', 'Download analysis CSV').should('be.visible')
    cy.contains('button', 'Import dataset').click()
    cy.contains('h2', 'Keyboard experiment').should('be.visible')
    cy.contains('button', 'Generate chart').should('be.visible')
    cy.document().its('documentElement.scrollWidth').should('be.lte', 360)
  })
})
