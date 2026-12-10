describe('Specialist study reports', () => {
  beforeEach(() => {
    cy.intercept('GET', '/api/accounts/get_user_profile_info', {
      email: 'researcher@example.test',
    })
    cy.intercept('GET', '/api/get_study_data', [
      ['11/01/2026', 42, 'Keyboard experiment', 'Trial timings'],
    ])
    cy.intercept('POST', '/api/load_study', { studyFlow: [] })
    cy.intercept('GET', '/api/analytics/42/analysis-dataset', {
      body: {
        name: 'Keyboard experiment',
        headers: ['Participant code', 'Duration (s)'],
        rows: [
          ['P-1', 3],
          ['P-2', 5],
        ],
      },
    }).as('analysisDataset')
    cy.intercept('GET', '/api/analytics/42/summary', {})
    cy.intercept('GET', '/api/analytics/42/learning-curve', { body: [] }).as(
      'curve',
    )
    cy.intercept('GET', '/api/analytics/42/task-performance', { body: [] }).as(
      'performance',
    )
    cy.intercept('GET', '/api/analytics/42/participants*', { data: [] }).as(
      'participants',
    )
  })

  it('preserves specialist reports for the study-session handoff', () => {
    cy.visit('/specialist-analysis?study=42&engine=charts&source=study')
    cy.wait(['@curve', '@performance', '@participants'])
    cy.get('section[aria-labelledby="study-overview"]').within(() => {
      cy.contains('h2', 'Experiment overview').should('be.visible')
      cy.contains('Custom Formula').should('be.visible')
      cy.contains('Learning Curve').should('be.visible')
      cy.contains('Task Performance').should('be.visible')
      cy.contains('Participant Data').should('be.visible')
    })
  })

  it('opens the unified workspace from the older analytics URL', () => {
    cy.visit('/data-analytics?study=42')
    cy.location('pathname').should('eq', '/stats')
    cy.wait('@analysisDataset')
    cy.contains('h1', 'Research workspace').should('be.visible')
    cy.contains('strong', 'Keyboard experiment').should('be.visible')
  })
})
