<template>
  <div>
    <v-container class="mt-5">
      <v-row>
        <v-col cols="12" md="10">
          <form @submit.prevent="submit">
            <!-- Study Details in a card -->
            <h2 class="text-h6 font-weight-bold mb-2">Study Details</h2>
            <v-card class="pa-4 mb-6">
              <StudyDetails
                v-model:studyName="studyName"
                v-model:studyDescription="studyDescription"
                v-model:studyDesignType="studyDesignType"
                v-model:participantCount="participantCount"
                :studyNameRules="studyNameRules"
                :studyDescriptionRules="studyDescriptionRules"
                :studyDesignTypeRules="studyDesignTypeRules"
                :participantCountRules="participantCountRules"
              />
            </v-card>
            <h2 class="text-h6 font-weight-bold mb-2">Study flow</h2>
            <p class="text-body-2 mb-3">
              Drag blocks or use the arrow buttons to change their order.
              Factors define the conditions used by tasks.
            </p>
            <v-alert
              v-if="flowError"
              type="warning"
              variant="tonal"
              class="mb-3"
              >{{ flowError }}</v-alert
            >
            <draggable
              v-model="blocks"
              item-key="id"
              handle=".block-handle"
              :animation="180"
              class="d-flex flex-column ga-3"
            >
              <template #item="{ element: block, index }">
                <v-card variant="outlined" class="pa-4">
                  <div class="d-flex align-center ga-2 mb-3">
                    <h3 class="text-subtitle-1 font-weight-medium mr-auto">
                      {{ blockTitle(block) }}
                    </h3>
                    <v-btn
                      icon="mdi-chevron-up"
                      variant="text"
                      size="small"
                      :disabled="index === 0"
                      :aria-label="`Move ${blockTitle(block)} up`"
                      @click="moveBlock(index, -1)"
                    />
                    <v-btn
                      icon="mdi-chevron-down"
                      variant="text"
                      size="small"
                      :disabled="index === blocks.length - 1"
                      :aria-label="`Move ${blockTitle(block)} down`"
                      @click="moveBlock(index, 1)"
                    />
                    <v-btn
                      v-tooltip="'Drag to reorder'"
                      class="block-handle"
                      icon="mdi-drag-vertical"
                      type="button"
                      variant="text"
                      size="small"
                      tabindex="-1"
                      :aria-label="`Drag ${blockTitle(block)} to reorder`"
                    />
                    <v-btn
                      v-if="
                        block.kind === 'consent' ||
                        block.kind === 'survey' ||
                        (block.kind === 'task' && tasks.length > 1)
                      "
                      icon="mdi-delete-outline"
                      variant="text"
                      size="small"
                      :aria-label="`Remove ${blockTitle(block)}`"
                      @click="removeBlock(index)"
                    />
                  </div>
                  <ConsentUpload
                    v-if="block.kind === 'consent'"
                    v-model:consentUpload="consentUpload"
                    v-model:showConsentPreview="showConsentPreview"
                  />
                  <div v-else-if="block.kind === 'task'">
                    <Task
                      :ref="el => (taskRefs[block.taskIndex] = el)"
                      :task="tasks[block.taskIndex]"
                      @update:task="updateTask(block.taskIndex, $event)"
                    />
                    <v-select
                      v-model="block.factorIndex"
                      :items="factorChoices"
                      label="Factor for this task"
                      hint="Add or rename conditions in the Factors block."
                      persistent-hint
                    />
                  </div>
                  <div v-else-if="block.kind === 'survey'">
                    <p
                      v-if="block.format !== 'none' && surveyCondition(index)"
                      class="text-body-2 mb-3"
                    >
                      Export condition · {{ surveyCondition(index) }}
                    </p>
                    <StudySurveyBlock v-model="blocks[index]" />
                  </div>
                  <div v-else-if="block.kind === 'factors'">
                    <v-expansion-panels multiple v-model="expandedFPanels">
                      <v-expansion-panel
                        v-for="(factor, index) in factors"
                        :key="index"
                      >
                        <v-expansion-panel-title
                          @click="toggleFactorPanel(index)"
                        >
                          <template v-slot:default="{}">
                            <div
                              style="
                                display: flex;
                                justify-content: space-between;
                                align-items: center;
                                width: 100%;
                              "
                            >
                              <span>{{
                                'Factor ' + String.fromCharCode(65 + index)
                              }}</span>
                            </div>
                          </template>
                        </v-expansion-panel-title>
                        <v-expansion-panel-text>
                          <Factor
                            :ref="el => (factorRefs[index] = el)"
                            :factor="factor"
                          />
                        </v-expansion-panel-text>
                      </v-expansion-panel>
                    </v-expansion-panels>

                    <div class="action-btns">
                      <v-btn
                        @click="addTaskFactor('factor')"
                        color="grey"
                        class="add-rmv-btn"
                        >+</v-btn
                      >
                      <v-btn
                        @click="
                          displayDialog({
                            title: 'Remove Confirmation',
                            text: 'Are you sure you want to remove this factor?',
                            source: 'factor',
                          })
                        "
                        :disabled="!canRemoveFactor"
                        color="grey"
                        class="add-rmv-btn"
                        >-</v-btn
                      >
                    </div>
                  </div>
                </v-card>
              </template>
            </draggable>
            <div class="d-flex flex-wrap ga-2 mt-3">
              <v-btn
                v-if="!blocks.some(block => block.kind === 'consent')"
                variant="outlined"
                prepend-icon="mdi-plus"
                @click="addConsent"
                >Add consent</v-btn
              >
              <v-btn
                variant="outlined"
                prepend-icon="mdi-plus"
                @click="addTaskFactor('task')"
                >Add task</v-btn
              >
              <v-btn
                variant="outlined"
                prepend-icon="mdi-plus"
                @click="addSurvey"
                >Add survey</v-btn
              >
            </div>

            <!-- Provide a template Survey to help -->
            <v-btn
              class="mt-8"
              variant="text"
              color="primary"
              prepend-icon="mdi-download"
              href="/sample_survey.json"
              download
            >
              Download Template Questionnaire
            </v-btn>

            <!-- Save & Exit Buttons -->
            <v-row class="btn-row mt-8" justify="center">
              <v-btn
                class="me-4 save-exit-btn"
                @click="
                  displayDialog({
                    title: 'Exit Confirmation',
                    text: 'Are you sure you want to exit before saving?',
                    source: 'exit',
                  })
                "
                >Exit</v-btn
              >
              <v-btn
                class="me-4 save-exit-btn"
                type="submit"
                :disabled="!isFormValid"
                >Save</v-btn
              >
            </v-row>
          </form>
        </v-col>
      </v-row>

      <!-- Confirmation Dialog Pop-ups -->
      <div class="text-center pa-4">
        <v-dialog v-model="dialog" max-width="400" persistent>
          <v-card
            prepend-icon="mdi-alert-outline"
            :text="dialogDetails.text"
            :title="dialogDetails.title"
          >
            <template v-slot:actions>
              <v-spacer />
              <v-btn @click="closeDialog()">Cancel</v-btn>
              <v-btn @click="closeDialog(dialogDetails.source)">Agree</v-btn>
            </template>
          </v-card>
        </v-dialog>
      </div>

      <!-- Top Alert -->
      <v-alert v-if="saveStatus" :type="alertType" class="top-alert" closable>
        {{ alertMessage }}
      </v-alert>
    </v-container>
  </div>

  <v-snackbar v-model="collapseError" :timeout="2000" color="red">
    {{ collapseErrorMsg }}
  </v-snackbar>
</template>

<script>
import { ref } from 'vue'
import { useRouter } from 'vue-router'
import api from '@/axiosInstance'

import Task from '../components/Task.vue'
import Factor from '../components/Factor.vue'
import StudyDetails from '@/components/StudyDetails.vue'
import ConsentUpload from '@/components/ConsentUpload.vue'
import StudySurveyBlock from '@/components/StudySurveyBlock.vue'
import draggable from 'vuedraggable'
import { useStudyStore } from '@/stores/study'

// Stable keys keep uploaded forms and task values attached during drag and drop.
function newBlockId() {
  return Array.from(crypto.getRandomValues(new Uint8Array(12)), byte =>
    byte.toString(16).padStart(2, '0'),
  ).join('')
}

export default {
  components: {
    Task,
    Factor,
    StudyDetails,
    ConsentUpload,
    StudySurveyBlock,
    draggable,
  },

  setup() {
    const router = useRouter()
    const exit = () => router.push({ name: 'UserStudies' })

    return {
      exit,
      taskRefs: ref([]),
      factorRefs: ref([]),
    }
  },

  data() {
    return {
      studyName: '',
      studyDescription: '',
      studyDesignType: null,
      participantCount: '',
      tasks: [],
      blocks: [
        { id: 'consent', kind: 'consent' },
        { id: 'pre', kind: 'survey', title: 'Pre-survey', format: 'none' },
        { id: 'factors', kind: 'factors' },
        { id: 'post', kind: 'survey', title: 'Post-survey', format: 'none' },
      ],
      factors: [],
      expandedFPanels: [0],

      // FILE UPLOADS
      //Consent
      consentUpload: null,
      showConsentPreview: false,
      // input validation for form fields (not tasks or factors)
      studyNameRules: [
        v => !!v || 'Study name is required.',
        v => v.length >= 2 || 'Study name must be at least 2 characters.',
        v => v.length <= 25 || 'Study name must be less than 25 characters.',
      ],
      studyDescriptionRules: [
        v =>
          v.length <= 250 ||
          'Study description must be less than 250 characters.',
      ],
      studyDesignTypeRules: [v => !!v || 'Must choose a study design type.'],
      participantCountRules: [v => v > 0 || 'Need at least 1 participant.'],
      dialog: false,
      dialogDetails: { title: '', text: '', source: '' },
      collapseError: false,
      collapseErrorMsg: 'Cannot collapse with improperly filled field(s)',
      saveStatus: false,
      alertType: 'success',
      alertMessage: '',
      studyID: null,
      editMode: false,
    }
  },

  computed: {
    isFormValid() {
      const validate = (rules, value) =>
        rules.every(rule => rule(value) === true)

      const tasksValid = this.tasks.every(
        (task, index) =>
          task.taskName?.trim() && this.taskRefs[index]?.validateTaskFields(),
      )
      const factorsValid = this.expandedFPanels.every(
        index => this.factorRefs[index]?.validateFactorFields?.() ?? true,
      )

      return (
        validate(this.studyNameRules, this.studyName) &&
        validate(this.studyDescriptionRules, this.studyDescription) &&
        validate(this.studyDesignTypeRules, this.studyDesignType) &&
        validate(this.participantCountRules, this.participantCount) &&
        !this.flowError &&
        tasksValid &&
        factorsValid
      )
    },
    flowError() {
      if (this.blocks.length > 100) return 'Use at most 100 study blocks.'
      const active = this.blocks.filter(
        block =>
          block.kind !== 'factors' &&
          (block.kind !== 'survey' || block.format !== 'none'),
      )
      if (this.consentUpload && active[0]?.kind !== 'consent') {
        return 'Move consent before the first task or survey when a consent PDF is attached.'
      }
      if (
        this.blocks.some(
          block => block.kind === 'task' && !this.factors[block.factorIndex],
        )
      ) {
        return 'Assign a factor to each task before saving.'
      }
      if (
        this.blocks.some(
          block =>
            block.kind === 'survey' &&
            block.format !== 'none' &&
            (!block.title?.trim() ||
              (block.format === 'custom' && !block.definition)),
        )
      ) {
        return 'Give each enabled survey a title and upload a JSON file for each custom survey.'
      }
      if (
        this.blocks.some(
          block =>
            block.kind === 'survey' &&
            block.format === 'likert' &&
            (!block.likertItems?.length ||
              block.likertItems.some(item => !item.text?.trim())),
        )
      )
        return 'Enter a statement for each Likert item before saving.'
      return ''
    },
    factorChoices() {
      return this.factors.map((factor, value) => ({
        title: factor.factorName || `Factor ${String.fromCharCode(65 + value)}`,
        value,
      }))
    },
    canRemoveFactor() {
      return this.factors.length > 1
    },
  },

  mounted() {
    const studyStore = useStudyStore()
    this.studyID = studyStore.currentStudyID
    this.editMode = !!this.studyID

    if (this.editMode) {
      this.fetchStudyDetails(this.studyID)
    } else {
      // Clean out leftover edit fields
      this.studyName = ''
      this.studyDescription = ''
      this.studyDesignType = null
      this.participantCount = ''
      this.tasks = []
      this.factors = []
      this.addTaskFactor('task')
      this.addTaskFactor('factor')
    }
  },

  methods: {
    surveyCondition(index) {
      const task = this.blocks
        .slice(0, index)
        .findLast(block => block.kind === 'task')
      return this.factors[task?.factorIndex]?.factorName
    },
    blockTitle(block) {
      if (block.kind === 'task')
        return this.tasks[block.taskIndex]?.taskName || 'Task'
      if (block.kind === 'survey') return block.title || 'Survey'
      return block.kind === 'consent' ? 'Consent' : 'Factors'
    },
    moveBlock(index, offset) {
      const [block] = this.blocks.splice(index, 1)
      this.blocks.splice(index + offset, 0, block)
    },
    addConsent() {
      this.blocks.unshift({ id: 'consent', kind: 'consent' })
    },
    addSurvey() {
      this.blocks.push({
        id: newBlockId(),
        kind: 'survey',
        title: 'Survey',
        format: 'none',
      })
    },
    removeBlock(index) {
      const [block] = this.blocks.splice(index, 1)
      if (block.kind === 'consent') {
        this.consentUpload = null
        this.showConsentPreview = false
      }
      if (block.kind === 'task') {
        // Task references follow the persisted task list, independent of block order.
        this.tasks.splice(block.taskIndex, 1)
        for (const taskBlock of this.blocks) {
          if (
            taskBlock.kind === 'task' &&
            taskBlock.taskIndex > block.taskIndex
          )
            taskBlock.taskIndex--
        }
      }
    },
    async convertFileToBase64(file) {
      return new Promise((resolve, reject) => {
        const reader = new FileReader()
        reader.onload = () => {
          const base64String = reader.result.split(',')[1] // Strip the data prefix
          resolve({
            filename: file.name,
            content: base64String,
          })
        }
        reader.onerror = reject
        reader.readAsDataURL(file)
      })
    },
    addTaskFactor(type) {
      const isTask = type === 'task'
      const list = isTask ? this.tasks : this.factors

      list.push(
        isTask
          ? {
              taskName: '',
              taskDescription: '',
              taskDirections: '',
              taskDuration: '',
              measurementOptions: [],
            }
          : { factorName: '', factorDescription: '' },
      )
      if (isTask) {
        const lastTask = this.blocks.findLastIndex(
          block => block.kind === 'task',
        )
        const position =
          lastTask === -1
            ? this.blocks.findIndex(block => block.kind === 'factors')
            : lastTask + 1
        this.blocks.splice(position, 0, {
          id: newBlockId(),
          kind: 'task',
          taskIndex: list.length - 1,
          factorIndex: this.factors.length <= 1 ? 0 : null,
        })
      } else {
        this.expandedFPanels.push(list.length - 1)
      }
    },

    removeFactor() {
      const lastIndex = this.factors.length - 1
      this.factors.pop()
      for (const block of this.blocks) {
        if (block.kind === 'task' && block.factorIndex === lastIndex)
          block.factorIndex = null
      }
      this.expandedFPanels = this.expandedFPanels.filter(
        index => index !== lastIndex,
      )
    },

    updateTask(index, updatedTask) {
      this.tasks[index] = { ...updatedTask }
    },

    toggleFactorPanel(index) {
      const factorRef = this.factorRefs[index]
      if (!factorRef?.validateFactorFields?.()) {
        if (!this.expandedFPanels.includes(index)) {
          this.expandedFPanels.push(index)
          this.collapseError = true
        }
      } else {
        this.expandedFPanels = this.expandedFPanels.filter(i => i !== index)
      }
    },

    displayDialog(details) {
      this.dialogDetails = details
      this.dialog = true
    },

    closeDialog(action) {
      if (action === 'factor') {
        this.removeFactor()
      } else if (action === 'exit') {
        this.exit()
      }
      this.dialog = false
    },

    studySaveStatus(type, msg) {
      this.alertType = type
      this.alertMessage = msg
      this.saveStatus = true
      setTimeout(() => (this.saveStatus = false), 1500)
    },

    // Retrieve study details if we are editing an existing study
    async fetchStudyDetails(studyID) {
      try {
        const response = await api.post(
          `/load_study`,
          { studyID },
          { headers: { 'Content-Type': 'application/json' } },
        )
        const study = response.data

        Object.assign(this, {
          studyName: study.studyName,
          studyDescription: study.studyDescription,
          studyDesignType: study.studyDesignType,
          participantCount: study.participantCount,
          tasks: study.tasks.map(t => ({
            ...t,
            taskDuration: t.taskDuration !== null ? t.taskDuration : '',
          })),
          factors: study.factors,
        })

        // Consent form
        await this.fetchConsentForm(studyID)
        if (study.studyFlow) {
          this.blocks = study.studyFlow
        } else {
          this.blocks.splice(
            2,
            0,
            ...this.tasks.map((_, taskIndex) => ({
              id: newBlockId(),
              kind: 'task',
              taskIndex,
            })),
          )
          await this.fetchSurveyForm(studyID, 'pre')
          await this.fetchSurveyForm(studyID, 'post')
        }
      } catch (error) {
        console.error('Failed to fetch study details:', error)
      }
    },

    async fetchConsentForm(studyID) {
      try {
        const consentResponse = await api.post(
          '/get_study_consent_form',
          { study_id: studyID },
          { responseType: 'blob' },
        )
        if (consentResponse.status === 200) {
          const fileName =
            consentResponse.headers['x-original-filename'] || 'consent_form.pdf'
          this.consentUpload = new File([consentResponse.data], fileName, {
            type: 'application/pdf',
          })
        }
      } catch (err) {
        if (err.response.status !== 204) {
          console.warn('Consent form retrieval failed:', err)
        }
      }
    },

    async fetchSurveyForm(studyID, type) {
      try {
        const response = await api.post(
          '/get_study_survey_form',
          { study_id: studyID, survey_type: type },
          { responseType: 'blob' },
        )
        if (response.status === 200) {
          const fileName =
            response.headers['x-original-filename'] ||
            `${type}_survey_questionnaire.json`
          const file = new File([response.data], fileName, {
            type: 'application/json',
          })
          Object.assign(
            this.blocks.find(block => block.id === type),
            {
              format: 'custom',
              filename: file.name,
              definition: JSON.parse(await file.text()),
            },
          )
        }
      } catch (err) {
        if (err.response.status !== 204) {
          console.warn(`${type} survey form retrieval failed:`, err)
        }
      }
    },

    async submit() {
      const payload = {
        studyName: this.studyName,
        studyDescription: this.studyDescription,
        studyDesignType: this.studyDesignType,
        participantCount: this.participantCount,
        tasks: this.tasks,
        factors: this.factors,
        studyID: this.studyID,
        studyFlow: this.blocks,
      }

      // Handle base64 encoding of all forms currently uploaded
      if (this.consentUpload) {
        payload.consentFile = await this.convertFileToBase64(this.consentUpload)
      }
      try {
        const path = this.editMode ? `/overwrite_study` : `/create_study`

        await api.post(path, payload)

        this.studySaveStatus('success', 'Study saved successfully!')
        setTimeout(() => this.exit(), 1500)
      } catch (error) {
        console.error('Submit error:', error.response?.data || error.message)
        this.studySaveStatus(
          'error',
          error.response?.data?.error || 'Study failed to save!',
        )
      }
    },
  },
}
</script>

<style scoped>
.block-handle {
  cursor: grab;
}
.block-handle:active {
  cursor: grabbing;
}
.btn-row {
  display: flex;
  margin-top: 50px;
}
.save-exit-btn {
  min-height: 40px;
  min-width: 125px;
}
.action-btns {
  display: flex;
  justify-content: flex-end;
  margin-top: 10px;
  gap: 1px;
}
.add-rmv-btn {
  max-height: 25px;
  min-width: 25px;
  font-size: larger;
}
.flex-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 20px;
}
.top-alert {
  position: fixed;
  top: 0;
  left: 0;
  width: 100%;
  z-index: 2000;
  border-radius: 8px;
  box-shadow: 0 2px 5px rgba(0, 0, 0, 0.2);
}
</style>
