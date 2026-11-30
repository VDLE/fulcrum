<script setup>
import { ref } from 'vue'
import { color as parseColor } from 'd3'

const picker = ref(null)
let applyColor

function open(label, currentColor, apply) {
  const input = picker.value
  if (!input) return

  applyColor = apply
  input.value = parseColor(currentColor)?.formatHex() ?? '#000000'
  input.setAttribute('aria-label', `Color for ${label}`)

  if (typeof input.showPicker === 'function') {
    try {
      input.showPicker()
      return
    } catch {
      // Some browsers open native color controls through click instead.
    }
  }
  input.click()
}

function change(event) {
  applyColor?.(event.target.value)
}

defineExpose({ open })
</script>

<template>
  <input
    ref="picker"
    class="chart-mark-color-input"
    type="color"
    tabindex="-1"
    aria-label="Chart color"
    @change="change"
  />
</template>

<style scoped>
.chart-mark-color-input {
  position: fixed;
  inset: 50% auto auto 50%;
  width: 1px;
  height: 1px;
  opacity: 0;
  pointer-events: none;
}
</style>
