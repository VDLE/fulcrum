<script setup>
import { useId } from 'vue'

defineProps({
  label: { type: String, required: true },
  options: { type: Array, required: true },
  placeholder: { type: String, default: 'Choose an option' },
  empty: { type: [String, Number], default: null },
})
const model = defineModel({ required: true })
const labelId = useId()
</script>

<template>
  <label class="control">
    <span :id="labelId">{{ label }}</span>
    <select v-model="model" class="research-input" :aria-labelledby="labelId">
      <option :value="empty">{{ placeholder }}</option>
      <option
        v-for="option in options"
        :key="option.value"
        :value="option.value"
      >
        {{ option.title }}
      </option>
    </select>
  </label>
</template>
