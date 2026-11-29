<script setup>
import { computed, ref } from 'vue'
import Questionnaire from '@/components/Questionnaire.vue'
import api from '@/axiosInstance'
import { questionnaireForm } from '@/utility/ueq'

const block = defineModel({ type: Object, required: true })
const preview = ref(false)
const error = ref('')
const pending = ref(false)
const formats = [
  { title: 'No survey', value: 'none' },
  { title: 'Custom JSON', value: 'custom' },
  { title: 'UEQ-S (8 items)', value: 'ueqs' },
  { title: 'UEQ (26 items)', value: 'ueq' },
]
const form = computed(() =>
  block.value.format === 'custom'
    ? block.value.definition && {
        ...block.value.definition,
        title: block.value.title,
      }
    : ['ueqs', 'ueq'].includes(block.value.format)
      ? questionnaireForm(block.value.format, block.value.title)
      : null,
)

async function upload(selection) {
  const file = Array.isArray(selection) ? selection[0] : selection
  error.value = ''
  block.value = { ...block.value, definition: null, filename: '' }
  if (!file) return
  pending.value = true
  try {
    const { data } = await api.post(
      '/validate_survey_upload',
      JSON.parse(await file.text()),
    )
    block.value = { ...block.value, definition: data, filename: file.name }
  } catch (err) {
    error.value =
      err.response?.data?.error_message || 'Choose a valid survey JSON file.'
  } finally {
    pending.value = false
  }
}
</script>

<template>
  <v-text-field
    :model-value="block.title"
    label="Survey title"
    maxlength="100"
    @update:model-value="block = { ...block, title: $event }"
  />
  <v-select
    :model-value="block.format"
    :items="formats"
    :disabled="pending"
    label="Survey type"
    @update:model-value="block = { ...block, format: $event }"
  />
  <template v-if="block.format === 'custom'">
    <v-file-input
      label="Custom questionnaire (JSON)"
      accept=".json"
      :disabled="pending"
      @update:model-value="upload"
    />
    <p v-if="block.filename" class="text-body-2 mb-2">
      Selected file · {{ block.filename }}
    </p>
    <v-alert v-if="error" type="error" variant="tonal">{{ error }}</v-alert>
  </template>
  <v-btn v-if="form" variant="outlined" @click="preview = true"
    >Preview survey</v-btn
  >
  <v-dialog v-model="preview" max-width="900">
    <v-card :title="block.title">
      <v-card-text
        ><Questionnaire v-if="preview && form" :survey-json="form"
      /></v-card-text>
      <v-card-actions
        ><v-btn @click="preview = false">Close</v-btn></v-card-actions
      >
    </v-card>
  </v-dialog>
</template>
