<script setup>
defineProps({ types: { type: Object, required: true } })
const type = defineModel({ type: String, required: true })
</script>

<template>
  <label>
    Chart type
    <select v-model="type">
      <option v-for="(label, value) in types" :key="value" :value="value">
        {{ label }}
      </option>
    </select>
  </label>
</template>

<style scoped>
label {
  display: grid;
  gap: 0.3rem;
  font-size: 0.875rem;
}

select {
  appearance: auto;
  width: 100%;
  border: 1px solid rgba(var(--v-theme-on-surface), 0.42);
  min-height: 2.75rem;
  border-radius: 4px;
  padding-inline: 0.75rem;
}
</style>
