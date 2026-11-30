<template>
  <div>
    <v-alert v-if="saveError" type="error" variant="tonal" class="mb-3">
      Could not save the survey.
      <v-btn variant="text" @click="saveSurveyResults(surveyResultsJson)"
        >Retry</v-btn
      >
    </v-alert>
    <Questionnaire
      :surveyJson="surveyJson"
      :readOnly="false"
      @submit="saveSurveyResults"
    />
  </div>
</template>

<script>
import Questionnaire from '@/components/Questionnaire.vue'
import api from '@/axiosInstance'

export default {
  name: 'SessionSurvey',
  components: { Questionnaire },
  props: {
    surveyJson: { type: Object, required: true },
    participantSessId: { type: Number, required: true },
    survey_type: { type: String, required: true },
    blockId: { type: String, default: null },
  },
  data() {
    return {
      surveyResultsJson: null,
      saveInProgress: false,
      saveError: false,
    }
  },
  methods: {
    async saveSurveyResults(data) {
      if (this.saveInProgress) return
      this.saveError = false
      this.surveyResultsJson = data

      if (!this.participantSessId || !this.survey_type) {
        return // Missing fields to save properly
      }

      this.saveInProgress = true // Prevent spam, resulting in multiple saves/endpoint calls
      try {
        const path = this.blockId
          ? '/save_study_block_response'
          : '/save_survey_results'
        await api.post(path, {
          participant_session_id: this.participantSessId,
          ...(this.blockId
            ? { block_id: this.blockId }
            : { survey_type: this.survey_type }),
          results: this.surveyResultsJson,
        })
        this.$emit('submit')
      } catch (error) {
        this.saveError = true
        console.error(
          `Failed to save ${this.survey_type} survey results:`,
          error.response?.data || error.message,
        )
      } finally {
        this.saveInProgress = false
      }
    },
  },
}
</script>

<style scoped>
.btn-row {
  display: flex;
  margin-top: 50px;
}
.quit-next-btn {
  min-height: 40px;
  min-width: 200px;
}
</style>
