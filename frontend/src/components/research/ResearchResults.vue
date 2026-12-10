<script setup>
import { computed } from 'vue'
import { summaryMeasures } from '@/utility/research/project'
import { tests } from '@/utility/research/analysis'

const props = defineProps({
  result: { type: Object, required: true },
  restored: Boolean,
})
const descriptive = computed(
  () => props.result.selection.test === 'descriptive',
)
const number = new Intl.NumberFormat(undefined, { maximumSignificantDigits: 8 })
function display(value) {
  if (Array.isArray(value))
    return value.length ? value.map(display).join(', ') : 'No repeated values'
  if (value === null) return 'Unavailable'
  if (Math.abs(value) < 0.0001 && value !== 0) return value.toExponential(4)
  return number.format(value)
}
</script>

<template>
  <h3 class="text-h6">{{ tests[result.selection.test] }} results</h3>
  <p>
    {{ result.dataset }} · {{ result.variables.outcome
    }}<template v-if="result.variables.group">
      · Grouped by {{ result.variables.group }}</template
    >
  </p>
  <p v-if="restored">
    Imported results. Run the analysis again to recompute them.
  </p>
  <dl v-if="result.statistic" class="test-results">
    <div>
      <dt>{{ result.statistic.name }} statistic</dt>
      <dd>{{ display(result.statistic.value) }}</dd>
    </div>
    <div>
      <dt>
        Degrees of freedom{{
          result.statistic.name === 'F' ? ' (between, within)' : ''
        }}
      </dt>
      <dd>{{ result.statistic.degreesOfFreedom.map(display).join(', ') }}</dd>
    </div>
    <div>
      <dt>{{ result.hypothesis ? 'Two-sided p-value' : 'P-value' }}</dt>
      <dd>{{ display(result.statistic.pValue) }}</dd>
    </div>
  </dl>
  <p v-if="result.statistic && result.statistic.pValue === null">
    The test could not calculate a p-value. Check that observations vary within
    groups or that paired differences vary.
  </p>
  <v-table density="compact">
    <caption class="text-left">
      Group summaries
    </caption>
    <thead>
      <tr>
        <th scope="col">Group or measurement</th>
        <th
          v-for="key in descriptive
            ? Object.keys(summaryMeasures)
            : ['n', 'mean']"
          :key="key"
          scope="col"
        >
          {{ summaryMeasures[key] }}
        </th>
      </tr>
    </thead>
    <tbody>
      <tr v-for="group in result.groups" :key="group.label">
        <th scope="row">{{ group.label }}</th>
        <td
          v-for="key in descriptive
            ? Object.keys(summaryMeasures)
            : ['n', 'mean']"
          :key="key"
        >
          {{ display(group[key]) }}
        </td>
      </tr>
    </tbody>
  </v-table>
</template>

<style scoped>
.test-results {
  display: flex;
  flex-wrap: wrap;
  gap: 1rem 2rem;
  margin: 0.85rem 0;
}
dt {
  font-size: 0.875rem;
}
dd {
  font-weight: 650;
  margin: 0;
}
</style>
