<script setup>
import { onMounted, ref } from 'vue'
import api from '@/axiosInstance'

defineProps({
  studyId: { type: String, default: null },
  disabled: Boolean,
})
defineEmits(['study-selected'])

const studies = ref([])
const loading = ref(false)
const error = ref(false)

async function refresh() {
  loading.value = true
  error.value = false
  try {
    const { data } = await api.get('/get_study_data')
    studies.value = (Array.isArray(data) ? data : []).map(
      ([, id, name, description]) => ({
        id: String(id),
        name,
        description,
      }),
    )
  } catch {
    error.value = true
  } finally {
    loading.value = false
  }
}

onMounted(refresh)
</script>

<template>
  <div class="d-flex flex-wrap align-start ga-2">
    <v-select
      class="study-picker"
      :model-value="studyId"
      :items="studies"
      :loading="loading"
      :disabled="disabled || loading"
      :error-messages="error ? 'Could not load studies.' : []"
      item-title="name"
      item-value="id"
      label="Experiment study"
      no-data-text="No studies available."
      variant="outlined"
      density="compact"
      hide-details="auto"
      @update:model-value="$emit('study-selected', $event)"
    >
      <template #item="{ props, item }">
        <v-list-item
          v-bind="props"
          role="option"
          :subtitle="item.raw.description"
        />
      </template>
    </v-select>
    <v-btn v-if="error" variant="text" :loading="loading" @click="refresh">
      Retry loading studies
    </v-btn>
  </div>
</template>

<style scoped>
.study-picker {
  min-width: 0;
}
</style>
