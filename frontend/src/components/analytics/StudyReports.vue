<script setup>
import { computed, onMounted, ref } from 'vue'
import analyticsApi from '@/api/analyticsApi'
import DashboardSummaryCard from './DashboardSummaryCard.vue'
import CustomFormulaInput from './CustomFormulaInput.vue'
import LearningCurveChart from './LearningCurveChart.vue'
import TaskPerformanceComparison from './TaskPerformanceComparison.vue'
import ParticipantBubbleChart from './ParticipantBubbleChart.vue'
import ParticipantTable from './ParticipantTable.vue'

const props = defineProps({
  studyId: { type: [String, Number], required: true },
  workspace: { type: String, required: true },
})

const loading = ref(true)
const error = ref('')
const learningCurve = ref([])
const taskPerformance = ref([])
const participants = ref([])
const selectedIds = ref([])
const chartParticipants = computed(() =>
  selectedIds.value.length
    ? participants.value.filter(participant =>
        selectedIds.value.includes(Number(participant.participantId)),
      )
    : participants.value,
)

onMounted(async () => {
  try {
    const [curve, performance, result] = await Promise.all([
      analyticsApi.getLearningCurveData(props.studyId),
      analyticsApi.getTaskPerformanceData(props.studyId),
      analyticsApi.getParticipantData(props.studyId),
    ])
    learningCurve.value = curve ?? []
    taskPerformance.value = performance ?? []
    participants.value = (result?.data ?? []).map((participant, index) => ({
      ...participant,
      sequentialNumber: index + 1,
    }))
  } catch {
    error.value = 'Could not load study reports.'
  } finally {
    loading.value = false
  }
})
</script>

<template>
  <div>
    <v-row>
      <v-col cols="12" md="9">
        <DashboardSummaryCard
          :study-id="studyId"
          :selected-participant-ids="selectedIds"
        />
      </v-col>
      <v-col cols="12" md="3">
        <CustomFormulaInput :study-id="studyId" />
      </v-col>
    </v-row>
  </div>
  <div v-if="workspace === 'charts'" class="mt-4">
    <v-row>
      <v-col cols="12" lg="6">
        <LearningCurveChart
          :study-id="studyId"
          :data="learningCurve"
          :loading="loading"
          :error="error || null"
          :selected-participant-ids="selectedIds"
        />
      </v-col>
      <v-col cols="12" lg="6">
        <TaskPerformanceComparison
          :study-id="studyId"
          :data="taskPerformance"
          :loading="loading"
          :error="error || null"
          :selected-participant-ids="selectedIds"
        />
      </v-col>
    </v-row>
    <h3 class="text-h6 mt-4">Participant comparison</h3>
    <ParticipantBubbleChart
      :study-id="studyId"
      :participant-data="chartParticipants"
      :loading="loading"
      :error="error || null"
    />
  </div>
  <ParticipantTable
    class="mt-4"
    :study-id="studyId"
    :participants="participants"
    :loading="loading"
    :error="error || null"
    @selection-change="selectedIds = $event.map(Number)"
  />
</template>
