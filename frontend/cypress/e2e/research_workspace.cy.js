describe('Research workspace', () => {
  it('runs a comparison, uses the same samples for a chart, and restores a removed chart', () => {
    cy.intercept('POST', '/api/stats/describe').as('describe')
    cy.visit('/stats')
    cy.get('input[type=file]').selectFile({
      contents: Cypress.Buffer.from(
        'participant_id,condition,score\n001,A,1\n002,A,4\n003,B,3\n004,B,8\n005,C,10\n006,C,11',
      ),
      fileName: 'pilot.csv',
    })
    cy.contains('strong', 'pilot.csv').should('be.visible')
    cy.focused().should('have.attr', 'id', 'data-heading')
    cy.contains('button', 'Next observations').click()
    cy.contains('td', '006').should('be.visible')
    cy.contains('button', 'Previous observations').click()
    cy.contains('td', '001').should('be.visible')
    cy.contains('label', 'Numeric measurement').find('select').select('score')
    cy.contains('label', 'Group or condition')
      .find('select')
      .select('condition')
    cy.contains('label', /^Analysis/)
      .find('select')
      .select('welch')
    cy.contains('label', 'First group').find('select').select('A')
    cy.contains('label', 'Second group').find('select').select('B')
    cy.contains('This analysis will leave out 2 rows from other groups').should(
      'be.visible',
    )
    cy.contains('button', 'Run analysis').click()
    cy.wait('@describe')
      .its('request.body.samples')
      .should('deep.equal', [
        [1, 4],
        [3, 8],
      ])
    cy.contains('dt', 'Two-sided p-value').should('be.visible')
    cy.contains('button', 'Use suggested box plot').click()
    cy.contains('button', 'Generate chart').click()
    cy.contains('summary', 'Chart values').click()
    cy.get('.chart-review tbody tr').should('have.length', 2)
    cy.contains('button', 'Remove chart').click()
    cy.contains('h2', 'Chart preview').should('not.exist')
    cy.contains('button', 'Undo chart removal').click()
    cy.contains('h2', 'Chart preview').should('be.visible')
  })
})
