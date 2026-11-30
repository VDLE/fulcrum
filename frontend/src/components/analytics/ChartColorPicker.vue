<script setup>
defineProps({
  color: { type: String, required: true },
  label: { type: String, required: true },
})
const emit = defineEmits(['change'])
</script>

<template>
  <input
    class="color-picker"
    type="color"
    :value="color"
    :aria-label="label"
    @change="emit('change', $event.target.value)"
  />
</template>

<style scoped>
.color-picker {
  display: block;
  width: 2.5rem;
  height: 2rem;
  cursor: pointer;
}
</style>
