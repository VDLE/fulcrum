<script setup>
import { useRoute } from 'vue-router'
import { useStudyStore } from '@/stores/study'
import { computed } from 'vue'
const route = useRoute()
const studyStore = useStudyStore()
studyStore.initializeFromSession()

// Use custom key only for StudyForm
const routerViewKey = computed(() => {
  if (['StatsEngine', 'SpecialistAnalysis'].includes(route.name)) return route.name
  return route.name === 'StudyForm'
    ? `StudyForm-${studyStore.formResetKey}`
    : route.fullPath
})
</script>

<template>
  <RouterView :key="routerViewKey" />
</template>
