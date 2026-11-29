<script setup>
import { onBeforeUnmount, onMounted, ref, watch } from 'vue'
import ChartMarkColorEditor from './ChartMarkColorEditor.vue'

const props = defineProps({
  marks: { type: String, required: true },
  scope: { type: String, default: '' },
  identify: { type: Function, default: null },
})

const chart = ref(null)
const editor = ref(null)
const colors = new Map()
const originalStyles = new WeakMap()
let observer

function namedMarks() {
  const counts = new Map()
  return [...chart.value.querySelectorAll(props.marks)].map(mark => {
    const datum = mark.__data__
    const label =
      props.identify?.(mark) ??
      (datum?.taskId != null
        ? `Task ${datum.taskId}`
        : mark.matches('.line-path')
          ? 'Line'
          : mark.matches('.data-point')
            ? 'Point'
            : 'Bar')
    const occurrence = (counts.get(label) ?? 0) + 1
    counts.set(label, occurrence)
    const key = JSON.stringify([
      props.scope,
      mark.getAttribute('class'),
      label,
      occurrence,
    ])
    return {
      mark,
      label: occurrence > 1 ? `${label} ${occurrence}` : label,
      key,
    }
  })
}

function updateMarks() {
  for (const { mark, label, key } of namedMarks()) {
    const property = mark.matches('.line-path') ? 'stroke' : 'fill'
    const saved = colors.get(key)
    if (saved) {
      if (!originalStyles.has(mark))
        originalStyles.set(mark, mark.style.getPropertyValue(property))
      mark.style.setProperty(property, saved)
    } else if (originalStyles.has(mark)) {
      mark.style.setProperty(property, originalStyles.get(mark))
      originalStyles.delete(mark)
    }
    mark.style.cursor = 'pointer'
    mark.setAttribute('tabindex', '0')
    mark.setAttribute('role', 'button')
    mark.setAttribute('aria-label', `Edit color for ${label}`)
  }
}

function selectMark(event) {
  const target = event.target.closest?.(props.marks)
  if (!target || !chart.value.contains(target)) return
  const { label, key } = namedMarks().find(({ mark }) => mark === target)
  const property = target.matches('.line-path') ? 'stroke' : 'fill'
  let current = getComputedStyle(target).getPropertyValue(property)
  const gradient = current.match(/#([^"')]+)["']?\)$/)
  if (gradient) {
    const stop = target.ownerSVGElement
      ?.getElementById(gradient[1])
      ?.querySelector('stop')
    if (stop) current = getComputedStyle(stop).stopColor
  }
  editor.value.open(label, current, color => {
    colors.set(key, color)
    updateMarks()
  })
}

function selectWithKeyboard(event) {
  if (!['Enter', ' '].includes(event.key) || !event.target.matches(props.marks))
    return
  event.preventDefault()
  selectMark(event)
}

onMounted(() => {
  updateMarks()
  observer = new MutationObserver(updateMarks)
  observer.observe(chart.value, { childList: true, subtree: true })
})
watch(() => props.scope, updateMarks, { flush: 'post' })
onBeforeUnmount(() => observer?.disconnect())
</script>

<template>
  <div ref="chart" @click="selectMark" @keydown="selectWithKeyboard">
    <slot />
    <ChartMarkColorEditor ref="editor" />
  </div>
</template>
