<template>
  <section>
    <v-alert v-if="unsupported.length" type="warning" class="mb-4">
      In-browser tracking cannot collect {{ unsupported.join(', ') }} in this
      block. Change the task measurements or choose desktop tracking.
      <v-btn variant="text" @click="$emit('back')">Tracking options</v-btn>
    </v-alert>
    <template v-else-if="saved">
      <v-alert type="success" class="mb-4">Tracking results saved.</v-alert>
      <v-btn color="primary" @click="$emit('submit')">Next</v-btn>
    </template>
    <template v-else-if="task">
      <p class="mb-2">Trial {{ results.length + 1 }} of {{ trials.length }}</p>
      <h2 class="text-h5 mb-2">{{ task.taskName }}</h2>
      <p v-if="factor" class="mb-4">Condition · {{ factor.factorName }}</p>
      <v-alert type="info" variant="tonal" class="mb-4">
        Fulcrum records {{ measurements.join(', ') || 'trial timing' }} in the
        task area while the trial is running.
      </v-alert>
      <section
        ref="taskArea"
        class="task-area pa-4 mb-4"
        tabindex="0"
        aria-label="Task area"
        @pointermove="recordMove"
        @mousedown="recordPointer('Mouse Clicks', $event)"
        @wheel.passive="recordPointer('Mouse Scrolls', $event)"
        @keydown="recordKey"
      >
        <p class="task-directions">{{ task.taskDirections }}</p>
        <v-textarea
          v-if="measurements.includes('Keyboard Inputs')"
          :key="results.length"
          :disabled="!capture"
          label="Task input"
          class="mt-4"
          hide-details
          autocomplete="off"
          spellcheck="false"
        />
      </section>
      <template v-if="capture">
        <p class="mb-3">Elapsed time · {{ elapsed }} s</p>
        <v-btn color="primary" @click="finishTrial">End trial</v-btn>
      </template>
      <template v-else>
        <v-btn color="primary" @click="beginTrial">Begin trial</v-btn>
        <v-btn v-if="!results.length" variant="text" @click="$emit('back')">
          Tracking options
        </v-btn>
      </template>
    </template>
    <template v-else>
      <v-alert v-if="saveError" type="error" class="mb-4">
        {{ saveError }}
      </v-alert>
      <v-btn color="primary" :loading="saving" @click="save">
        {{ saveError ? 'Retry save' : 'Save tracking results' }}
      </v-btn>
    </template>
  </section>
</template>

<script>
import { markRaw } from 'vue'
import api from '@/axiosInstance'
import {
  BROWSER_MEASUREMENTS,
  browserTrackingZip,
  createBrowserTrial,
} from '@/utility/browserTracking'

export default {
  props: {
    sessionParameters: { type: Object, required: true },
  },
  emits: ['back', 'submit'],
  data() {
    return {
      results: [],
      capture: null,
      elapsed: 0,
      timer: null,
      lastMove: null,
      saving: false,
      saved: false,
      saveError: '',
    }
  },
  computed: {
    trials() {
      return this.sessionParameters.trials
    },
    trial() {
      return this.trials[this.results.length]
    },
    task() {
      return this.sessionParameters.tasks[this.trial?.taskID]
    },
    factor() {
      return this.sessionParameters.factors[this.trial?.factorID]
    },
    measurements() {
      return this.task?.measurementOptions ?? []
    },
    unsupported() {
      const requested = this.trials.flatMap(
        trial =>
          this.sessionParameters.tasks[trial.taskID].measurementOptions ?? [],
      )
      return [...new Set(requested)].filter(
        name => !Object.hasOwn(BROWSER_MEASUREMENTS, name),
      )
    },
    timeLimit() {
      const minutes = Number(this.task?.taskDuration)
      return minutes > 0 ? minutes * 60 : Infinity
    },
  },
  beforeUnmount() {
    clearInterval(this.timer)
    this.capture = null
  },
  methods: {
    beginTrial() {
      if (this.capture) return
      this.capture = markRaw(createBrowserTrial(this.measurements))
      this.elapsed = 0
      this.lastMove = null
      this.$refs.taskArea.focus()
      this.timer = setInterval(() => {
        const elapsed = this.capture.elapsed()
        this.elapsed = Math.floor(elapsed)
        if (elapsed >= this.timeLimit) this.finishTrial()
      }, 100)
    },
    finishTrial() {
      if (!this.capture) return
      clearInterval(this.timer)
      this.results.push(this.capture)
      this.capture = null
      if (!this.trial) this.save()
    },
    coordinates(event) {
      const bounds = this.$refs.taskArea.getBoundingClientRect()
      const x = event.clientX - bounds.left
      const y = event.clientY - bounds.top
      if (x < 0 || y < 0 || x > bounds.width || y > bounds.height) return null
      return [x, y]
    },
    recordMove(event) {
      if (!this.capture || !this.measurements.includes('Mouse Movement')) return
      const position = this.coordinates(event)
      if (!position) return
      const [x, y] = position
      if (
        this.lastMove &&
        Math.hypot(x - this.lastMove[0], y - this.lastMove[1]) <= 10
      )
        return
      this.record('Mouse Movement', [x, y])
      this.lastMove = [x, y]
    },
    recordPointer(name, event) {
      if (!this.capture || !this.measurements.includes(name)) return
      const position = this.coordinates(event)
      if (position) this.record(name, position)
    },
    recordKey(event) {
      if (event.isComposing) return
      const key = event.key === 'Backspace' ? 'Key.backspace' : event.key
      this.record('Keyboard Inputs', [key])
    },
    record(name, values) {
      const now = performance.now()
      if (this.capture && this.capture.elapsed(now) <= this.timeLimit) {
        this.capture.record(name, values, now)
      }
    },
    async save() {
      if (
        this.saving ||
        this.saved ||
        this.results.length !== this.trials.length
      )
        return
      this.saving = true
      this.saveError = ''
      try {
        const json = {
          ...this.sessionParameters,
          trials: this.trials.map((trial, index) => ({
            ...trial,
            startedAt: this.results[index].startedAt,
          })),
        }
        const form = new FormData()
        form.append(
          'file',
          new Blob([browserTrackingZip(this.results)], {
            type: 'application/zip',
          }),
          'session_results.zip',
        )
        form.append('json', JSON.stringify(json))
        await api.post('/save_participant_session', form, {
          transformRequest: [data => data],
        })
        this.saved = true
      } catch {
        this.saveError =
          'Could not save tracking results. Keep this page open and retry.'
      } finally {
        this.saving = false
      }
    },
  },
}
</script>

<style scoped>
.task-area {
  border: 1px solid currentColor;
  border-radius: 4px;
}
.task-directions {
  white-space: pre-wrap;
}
</style>
