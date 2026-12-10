<template>
  <div>
    <v-row v-if="!completedSession">
      <v-col cols="12" md="10" offset-md="1">
        <v-progress-linear
          :model-value="progressTracker"
          height="10"
          color="primary"
          class="mb-6"
          striped
        />
      </v-col>
    </v-row>
    <v-container v-if="completedSession" class="mt-5 session-complete">
      <v-card class="pa-6" variant="outlined">
        <h1 ref="completionHeading" tabindex="-1" class="text-h5 mb-2">
          Session saved
        </h1>
        <p v-if="!completedSession.isValid" class="mb-5">
          This session was marked invalid. You can still analyze trials from
          other valid sessions in this study.
        </p>
        <p v-else-if="!trackingRequired && sessionJson.studyFlow" class="mb-5">
          Return to the study to export completed survey responses. This session
          ran without desktop tracking.
        </p>
        <p v-else-if="!trackingRequired" class="mb-5">
          This session saved participant information and notes. To collect
          trials for the research workspace, select a measurement on the task and run a
          new session with the tracking tool.
        </p>
        <p v-else class="mb-5">
          Open the study’s analysis table to review available trials, export a
          CSV, or create a chart.
        </p>
        <div class="d-flex flex-wrap ga-3">
          <v-btn
            :to="{
              name: 'StatsEngine',
              query: {
                study: sessionJson.study_id,
                dataset: !trackingRequired ? sessionJson.studyFlow?.find(block => block.kind === 'survey')?.format : undefined,
              },
            }"
            prepend-icon="mdi-chart-box-outline"
            color="primary"
          >
            Analyze study data
          </v-btn>
          <v-btn variant="outlined" @click="exit">Back to study</v-btn>
        </div>
      </v-card>
    </v-container>
    <v-container v-else-if="currStepIndex != null" class="mt-5">
      <v-row>
        <v-col cols="12" md="10" offset-md="1">
          <v-alert v-if="stepError" type="error" variant="tonal" class="mb-3">
            {{ stepError }}
            <v-btn variant="text" @click="retryAdvance">Retry</v-btn>
          </v-alert>
          <TrackingSetup
            v-if="
              currentStep?.kind === 'tracking' &&
              trackingRequired &&
              !trackingToolConnected &&
              !browserTracking
            "
            @submit="handleTrackingReady"
            @browser="browserTracking = true"
            @quit="exitSession"
          />
          <ConsentAckScreen
            v-else-if="currentStep?.kind === 'consent' && hasConsentForm"
            :display="true"
            :form="consentForm"
            :participantSessId="participantSessId"
            :studyId="sessionJson?.study_id"
            :liveSession="true"
            @submit="advanceNextStep"
          />
          <DemographicForm
            v-else-if="currentStep?.kind === 'demographics'"
            :participantSessId="participantSessId"
            @submit="advanceNextStep"
          />
          <SessionSurvey
            v-else-if="currentStep?.kind === 'survey' && currentSurvey"
            :key="currStepIndex"
            :surveyJson="currentSurvey"
            :participantSessId="participantSessId"
            :survey_type="currentStep.id || currentStep.format"
            :block-id="currentStep.id"
            @submit="advanceNextStep"
          />
          <BrowserTrackingPhase
            v-else-if="
              currentStep?.kind === 'tracking' &&
              trackingRequired &&
              browserTracking
            "
            :key="currStepIndex"
            :session-parameters="trackingParameters"
            @back="browserTracking = false"
            @submit="finishTrackingStep"
          />
          <TrackingPhase
            v-else-if="currentStep?.kind === 'tracking' && trackingRequired"
            :key="currStepIndex"
            :sessionParameters="trackingParameters"
            @submit="finishTrackingStep"
          />
          <section v-else-if="currentStep?.kind === 'instructions'">
            <h2 class="text-h5 mb-3">{{ currentStep.task.taskName }}</h2>
            <p class="mb-3">{{ currentStep.task.taskDirections }}</p>
            <p class="mb-4">
              Condition ·
              {{ sessionJson.factors[currentStep.trial.factorID]?.factorName }}
            </p>
            <v-btn color="primary" @click="advanceNextStep">Continue</v-btn>
          </section>
          <ResearcherNotes
            v-else-if="currentStep?.kind === 'notes'"
            :participantSessId="participantSessId"
            @submit="completeSession"
          />
        </v-col>
      </v-row>
    </v-container>
  </div>
  <!-- Exit button -->
  <v-btn
    v-if="!completedSession"
    class="quit-btn mb-4"
    color="primary"
    variant="text"
    prepend-icon="mdi-arrow-left"
    @click="confirmExit"
  >
    Exit
  </v-btn>

  <!-- Confirmation Exit Dialog -->
  <v-dialog v-model="exitDialogVisible" max-width="400" persistent>
    <v-card
      title="Exit Session?"
      text="Are you sure you want to exit the session? Progress for the current step will not be saved."
    >
      <template v-slot:actions>
        <v-spacer></v-spacer>
        <v-btn @click="exitDialogVisible = false">Cancel</v-btn>
        <v-btn @click="exitSession">Confirm</v-btn>
      </template>
    </v-card>
  </v-dialog>
</template>

<script>
import axios from 'axios'
import api from '@/axiosInstance'
import { useRouter } from 'vue-router'
import { useStudyStore } from '@/stores/study'
import TrackingSetup from '@/components/TrackingSetup.vue'
import ConsentAckScreen from '@/components/ConsentAckScreen.vue'
import DemographicForm from '@/components/DemographicForm.vue'
import SessionSurvey from '@/components/SessionSurvey.vue'
import TrackingPhase from '@/components/TrackingPhase.vue'
import BrowserTrackingPhase from '@/components/BrowserTrackingPhase.vue'
import { sessionSteps } from '@/utility/studyFlow'
import { questionnaireForm } from '@/utility/ueq'
import { ratingForm } from '@/utility/ratingQuestionnaires'
import ResearcherNotes from '@/components/ResearcherNotes.vue'

export default {
  components: {
    TrackingSetup,
    ConsentAckScreen,
    DemographicForm,
    SessionSurvey,
    TrackingPhase,
    BrowserTrackingPhase,
    ResearcherNotes,
  },

  setup() {
    const router = useRouter()
    const exit = () => {
      router.push({ name: 'UserStudies' })
    }
    return { exit }
  },

  data() {
    return {
      currStepIndex: null,
      stepError: '',
      advancing: false,
      completedSession: null,
      participantSessId: null,
      sessionJson: null,
      trackingRequired: true, // Not true if they selected no measurement options for any of their tasks
      trackingToolConnected: false,
      browserTracking: false,
      exitDialogVisible: false,
      // Consent vars
      consentForm: null,
      hasConsentForm: false,
      // Pre survey vars
      preSurveyForm: null,
      // Post survey vars
      postSurveyForm: null,
    }
  },

  async mounted() {
    this.participantSessId = useStudyStore().sessionID
  },

  watch: {
    async participantSessId(newVal) {
      if (!newVal) {
        console.warn('No participant session ID - redirecting')
        return this.exit()
      }

      await this.fetchSessionJson()
      if (!this.sessionJson?.study_id) {
        console.warn('Invalid session JSON - redirecting')
        return this.exit()
      }

      await this.fetchForms()
      await this.fetchCurrentStep()
      await this.checkSkipStep()
    },
  },

  computed: {
    steps() {
      return this.sessionJson ? sessionSteps(this.sessionJson) : []
    },
    currentStep() {
      return this.steps[this.currStepIndex]
    },
    trackingParameters() {
      const session = this.currentStep.session
      return this.sessionJson.studyFlow
        ? { ...session, studyFlowStep: this.currStepIndex }
        : session
    },
    currentSurvey() {
      const block = this.currentStep
      if (block?.kind !== 'survey') return null
      if (block.format === 'pre') return this.preSurveyForm
      if (block.format === 'post') return this.postSurveyForm
      if (block.format === 'custom')
        return { ...block.definition, title: block.title }
      if (['sus', 'likert'].includes(block.format)) return ratingForm(block)
      return questionnaireForm(block.format, block.title)
    },
    progressTracker() {
      return Number.isInteger(this.currStepIndex)
        ? (this.currStepIndex / this.steps.length) * 100
        : 0
    },
  },

  methods: {
    async completeSession(isValid) {
      this.completedSession = { isValid }
      const studyStore = useStudyStore()
      studyStore.setDrawerStudyID(this.sessionJson.study_id)
      studyStore.clearSessionID()
      await this.$nextTick()
      this.$refs.completionHeading?.focus()
    },

    // Move to next step in session workflow + save current step to db incase user wants to exit and come back later
    async advanceNextStep() {
      if (this.advancing) return
      this.advancing = true
      this.stepError = ''
      try {
        do {
          const response = await api.post('/update_current_session_step', {
            participant_session_id: this.participantSessId,
            expected_step: this.currStepIndex,
          })
          this.currStepIndex = response.data.current_step_index
        } while (this.shouldSkipStep())
      } catch (err) {
        console.error('Failed to update step:', err)
        this.stepError = 'Could not advance the session.'
      } finally {
        this.advancing = false
      }
    },

    shouldSkipStep() {
      return (
        (this.currentStep?.kind === 'consent' && !this.hasConsentForm) ||
        (this.currentStep?.kind === 'survey' && !this.currentSurvey) ||
        (this.currentStep?.kind === 'tracking' && !this.trackingRequired)
      )
    },

    async checkSkipStep() {
      if (this.shouldSkipStep()) await this.advanceNextStep()
    },

    async finishTrackingStep() {
      const index = this.currStepIndex
      await this.advanceNextStep()
      if (this.currStepIndex !== index) this.trackingToolConnected = false
    },

    async retryAdvance() {
      if (this.currentStep?.kind === 'tracking' && !this.shouldSkipStep())
        await this.finishTrackingStep()
      else await this.advanceNextStep()
    },

    handleTrackingReady() {
      this.trackingToolConnected = true
    },

    // Grabbing the json containing session details created & saved during Session Setup
    async fetchSessionJson() {
      try {
        const path = `/get_session_setup_json`
        const response = await api.post(path, {
          participant_session_id: this.participantSessId,
        })
        this.sessionJson = response.data

        // Check if they need our tracking tool or using their own stuff
        this.trackingRequired = Object.values(this.sessionJson.tasks).some(
          task => {
            return task.measurementOptions && task.measurementOptions.length > 0
          },
        )
      } catch (err) {
        console.error('Failed retrieving session JSON:', err)
      }
    },

    async fetchConsentForm() {
      try {
        const path = `/get_study_consent_form`
        const response = await api.post(
          path,
          { study_id: this.sessionJson.study_id },
          {
            responseType: 'blob',
          },
        )

        if (response.status === 200) {
          const fileName =
            response.headers['x-original-filename'] || 'consent_form.pdf'
          const blob = new File([response.data], fileName, {
            type: 'application/pdf',
          })
          this.consentForm = blob
          this.hasConsentForm = true
        } else if (response.status === 204) {
          this.hasConsentForm = false
        }
      } catch (err) {
        // Expected a consent form but failed to get it so still show ack dialog even if they cannot see the form
        console.warn('Error fetching consent form:', err)
        this.consentForm = null
        this.hasConsentForm = true // Supposed to but did not populate, but we can still get ack
      }
    },

    async fetchSurveyForm(survey_type) {
      try {
        const response = await api.post(
          '/get_study_survey_form',
          { study_id: this.sessionJson.study_id, survey_type: survey_type },
          { responseType: 'blob' },
        )
        if (response.status === 200) {
          const fileName =
            response.headers['x-original-filename'] ||
            `${survey_type}_survey_questionnaire.json`
          const file = new File([response.data], fileName, {
            type: 'application/json',
          })
          const text = await file.text()
          this[`${survey_type}SurveyForm`] = JSON.parse(text)
        }
      } catch (err) {
        if (err.response?.status !== 204) {
          console.warn(`${survey_type} survey form retrieval failed:`, err)
        }
      }
    },

    async fetchForms() {
      await this.fetchConsentForm()
      if (!this.sessionJson.studyFlow) {
        await this.fetchSurveyForm('pre')
        await this.fetchSurveyForm('post')
      }
    },

    // Allows us to know what step to start at if we are resuming an "in_progress" session currently
    async fetchCurrentStep() {
      try {
        const response = await api.post('/get_current_session_step', {
          participant_session_id: this.participantSessId,
        })
        this.currStepIndex = response.data.current_step_index
      } catch (err) {
        console.error('Failed to retrieve step index:', err)
      }
    },
    confirmExit() {
      this.exitDialogVisible = true
    },

    // Must ensure tracking executable is closed when trying to exit since it can be running anytime between TrackingSetup and TrackingPhase steps
    async shutdownTrackingTool() {
      try {
        await axios.post(
          'http://127.0.0.1:5001/shutdown_local_tracking',
          { auth_key: 'shutdownOK' },
          { withCredentials: true },
        )
      } catch (err) {
        console.log('Tracking tool was already closed:', err)
      }
    },

    // Route back to User Studies Workspace & set the session ID so the Study Panel seeds open automatically
    async exitSession() {
      if (!this.browserTracking) await this.shutdownTrackingTool()
      const studyStore = useStudyStore()
      studyStore.setDrawerStudyID(this.sessionJson?.study_id)
      studyStore.clearSessionID()
      this.$router.push({ name: 'UserStudies' })
    },
  },
}
</script>

<style scoped>
.session-complete {
  max-width: 50rem;
}
.btn-row {
  display: flex;
  margin-top: 50px;
}
.quit-btn {
  min-height: 40px;
  min-width: 200px;
}
</style>
