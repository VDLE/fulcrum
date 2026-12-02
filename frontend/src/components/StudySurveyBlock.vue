<script setup>
import { computed, ref } from 'vue'
import Questionnaire from '@/components/Questionnaire.vue'
import api from '@/axiosInstance'
import { questionnaireForm } from '@/utility/ueq'
import { ratingForm } from '@/utility/ratingQuestionnaires'

const block = defineModel({ type: Object, required: true })
const preview = ref(false)
const error = ref('')
const pending = ref(false)
const formats = [
  { title: 'No survey', value: 'none' },
  { title: 'Custom JSON', value: 'custom' },
  { title: 'UEQ-S (8 items)', value: 'ueqs' },
  { title: 'UEQ (26 items)', value: 'ueq' },
  { title: 'System Usability Scale (SUS)', value: 'sus' },
  { title: 'Likert (five-point agreement)', value: 'likert' },
]
const form = computed(() =>
  block.value.format === 'custom'
    ? block.value.definition && {
        ...block.value.definition,
        title: block.value.title,
      }
    : ['ueqs', 'ueq'].includes(block.value.format)
      ? questionnaireForm(block.value.format, block.value.title)
      : ['sus', 'likert'].includes(block.value.format)
        ? ratingForm(block.value)
        : null,
)

const newItem = () => ({ text: '', reverse: false })

function selectFormat(format) {
  const next = { ...block.value, format }
  if (format === 'likert' && !next.likertItems?.length)
    next.likertItems = [newItem()]
  block.value = next
}

function changeItems(items) {
  block.value = {
    ...block.value,
    likertItems: items,
    likertComposite: items.length >= 2 && Boolean(block.value.likertComposite),
  }
}

function editItem(index, change) {
  changeItems(
    block.value.likertItems.map((item, i) =>
      i === index ? { ...item, ...change } : item,
    ),
  )
}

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
    @update:model-value="selectFormat"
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
  <template v-if="block.format === 'likert'">
    <v-checkbox
      :model-value="Boolean(block.likertComposite)"
      :disabled="block.likertItems.length < 2"
      label="Score these statements together as one scale"
      hint="Enable when the statements measure the same construct."
      persistent-hint
      @update:model-value="block = { ...block, likertComposite: $event }"
    />
    <div v-for="(item, index) in block.likertItems" :key="index" class="mb-3">
      <v-text-field
        :model-value="item.text"
        :label="`Statement ${index + 1}`"
        maxlength="500"
        @update:model-value="editItem(index, { text: $event })"
      />
      <v-checkbox
        v-if="block.likertComposite"
        :model-value="item.reverse"
        label="Reverse-score this statement"
        hide-details
        @update:model-value="editItem(index, { reverse: $event })"
      />
      <v-btn
        v-if="block.likertItems.length > 1"
        variant="text"
        :aria-label="`Remove statement ${index + 1}`"
        @click="changeItems(block.likertItems.filter((_, i) => i !== index))"
        >Remove statement</v-btn
      >
    </div>
    <v-btn
      variant="text"
      :disabled="block.likertItems.length >= 50"
      @click="changeItems([...block.likertItems, newItem()])"
      >Add statement</v-btn
    >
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
