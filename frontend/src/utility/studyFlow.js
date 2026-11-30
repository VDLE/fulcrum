export function sessionSteps(session) {
  // Older sessions persist step numbers against this fixed sequence.
  if (!session.studyFlow) {
    return [
      { kind: 'consent' },
      { kind: 'demographics' },
      { kind: 'survey', format: 'pre' },
      { kind: 'tracking', session },
      { kind: 'survey', format: 'post' },
      { kind: 'notes' },
    ]
  }

  const taskIds = Object.keys(session.tasks)
  const steps = session.studyFlow.some(block => block.kind === 'consent')
    ? []
    : [{ kind: 'demographics' }]
  let skipTaskSurveys = false
  for (const block of session.studyFlow) {
    if (block.kind === 'consent') steps.push(block, { kind: 'demographics' })
    if (
      block.kind === 'survey' &&
      block.format !== 'none' &&
      !skipTaskSurveys
    ) {
      steps.push(block)
    }
    if (block.kind !== 'task') continue

    const id = taskIds[block.taskIndex]
    const task = session.tasks[id]
    const trials = session.trials.filter(trial => String(trial.taskID) === id)
    // A participant should only rate a bound condition they were assigned.
    skipTaskSurveys = Number.isInteger(block.factorIndex) && !trials.length
    if (!task || !trials.length) continue

    if (!task.measurementOptions?.length) {
      steps.push(
        ...trials.map(trial => ({ kind: 'instructions', task, trial })),
      )
      continue
    }
    // Adjacent tracked tasks share one tracker run. A survey ends that run.
    const previous = steps.at(-1)
    if (previous?.kind === 'tracking') {
      previous.session.trials.push(...trials)
      previous.session.tasks[id] = task
    } else {
      const parameters = { ...session }
      delete parameters.studyFlow
      steps.push({
        kind: 'tracking',
        session: { ...parameters, trials, tasks: { [id]: task } },
      })
    }
  }
  return [...steps, { kind: 'notes' }]
}

export function boundTrialPairs(study) {
  const blocks = study?.studyFlow?.filter(block => block.kind === 'task') ?? []
  if (!blocks.length) return []

  const pairs = blocks.map(block => ({
    taskID: study.tasks[block.taskIndex]?.taskID,
    factorID: study.factors[block.factorIndex]?.factorID,
  }))
  return pairs.every(pair => pair.taskID && pair.factorID) ? pairs : []
}
