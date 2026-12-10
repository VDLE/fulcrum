<script setup>
import { computed, ref, watch } from 'vue'

const props = defineProps({
  columns: { type: Array, required: true },
  rows: { type: Array, required: true },
  caption: { type: String, required: true },
  rowLabel: { type: String, required: true },
  pageSize: { type: Number, default: 10 },
})
const page = ref(0)
const start = computed(() => page.value * props.pageSize)
const end = computed(() =>
  Math.min(props.rows.length, start.value + props.pageSize),
)
watch(
  () => props.rows,
  () => {
    page.value = 0
  },
)
</script>

<template>
  <div>
    <v-table density="compact">
      <caption class="text-left">
        {{
          caption
        }}
      </caption>
      <thead>
        <tr>
          <th v-for="[key, title, detail] in columns" :key="key" scope="col">
            {{ title }}
            <small v-if="detail">{{ detail }}</small>
          </th>
        </tr>
      </thead>
      <tbody>
        <tr v-for="(row, index) in rows.slice(start, end)" :key="start + index">
          <td v-for="[key] in columns" :key="key">
            {{ row[key] === '' ? '—' : row[key] }}
          </td>
        </tr>
      </tbody>
    </v-table>
    <div
      v-if="rows.length > pageSize"
      class="d-flex flex-wrap align-center ga-2"
    >
      <v-btn variant="text" :disabled="page === 0" @click="page--"
        >Previous {{ rowLabel }}</v-btn
      >
      <span role="status">{{ start + 1 }}–{{ end }} of {{ rows.length }}</span>
      <v-btn variant="text" :disabled="end >= rows.length" @click="page++"
        >Next {{ rowLabel }}</v-btn
      >
    </div>
  </div>
</template>

<style scoped>
small {
  display: block;
  font-weight: normal;
}
td {
  white-space: pre-wrap;
  overflow-wrap: anywhere;
}
</style>
