import { createApp, nextTick } from 'vue'
import { strFromU8, unzipSync } from 'fflate'
import Papa from 'papaparse'
import { expect, test, vi } from 'vitest'
import api from '@/axiosInstance'
import BrowserTrackingPhase from './BrowserTrackingPhase.vue'

vi.mock('@/axiosInstance', () => ({ default: { post: vi.fn() } }))

test('uploads only task-area events and retains results for retry', async () => {
  api.post.mockRejectedValueOnce(new Error('Offline')).mockResolvedValueOnce({})
  const mouse = ['Mouse Movement', 'Mouse Clicks', 'Mouse Scrolls']
  const host = document.body.appendChild(document.createElement('div'))
  const app = createApp(BrowserTrackingPhase, {
    sessionParameters: {
      study_id: 1,
      participantSessId: 10,
      studyFlowStep: 2,
      tasks: { 12: { measurementOptions: [...mouse, 'Keyboard Inputs'] } },
      factors: { 13: { factorName: 'Control' } },
      trials: [{ taskID: 12, factorID: 13 }],
    },
  })
  for (const name of ['v-alert', 'v-btn', 'v-textarea']) {
    app.component(name, (_, { slots }) => slots.default?.())
  }
  const vm = app.mount(host)
  try {
    const area = host.querySelector('[aria-label="Task area"]')
    const keydown = key =>
      area.dispatchEvent(new KeyboardEvent('keydown', { key }))
    vi.spyOn(area, 'getBoundingClientRect').mockReturnValue({
      left: 10,
      top: 20,
      width: 200,
      height: 100,
    })
    const point = { clientX: 40, clientY: 60 }
    keydown('before')
    vm.beginTrial()
    await nextTick()
    // jsdom has no PointerEvent constructor.
    area.dispatchEvent(new MouseEvent('pointermove', point))
    area.dispatchEvent(new MouseEvent('mousedown', point))
    area.dispatchEvent(new WheelEvent('wheel', point))
    area.dispatchEvent(new WheelEvent('wheel', { clientX: 500, clientY: 60 }))
    keydown(',')
    keydown('Backspace')
    document.body.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'outside' }),
    )
    vm.finishTrial()
    await vi.waitFor(() => expect(vm.saveError).toBeTruthy())
    await vm.save()

    const [url, form] = api.post.mock.lastCall
    expect(url).toBe('/save_participant_session')
    expect(JSON.parse(form.get('json'))).toMatchObject({
      participantSessId: 10,
      studyFlowStep: 2,
      trials: [{ taskID: 12, factorID: 13, startedAt: expect.any(String) }],
    })
    const bytes = await new Promise((resolve, reject) => {
      const reader = new FileReader()
      reader.onload = () => resolve(new Uint8Array(reader.result))
      reader.onerror = reject
      reader.readAsArrayBuffer(form.get('file'))
    })
    const files = unzipSync(bytes)
    const rows = name =>
      Papa.parse(strFromU8(files[`browser_trial_1/${name}.csv`]), {
        header: true,
      }).data
    for (const name of mouse) {
      expect(rows(name)).toEqual([
        {
          Time: expect.any(String),
          running_time: expect.any(String),
          x: '30',
          y: '40',
        },
      ])
    }
    expect(rows('Keyboard Inputs').map(row => row.keys)).toEqual([
      ',',
      'Key.backspace',
    ])
    expect(vm.saved).toBe(true)
    expect(api.post).toHaveBeenCalledTimes(2)
  } finally {
    app.unmount()
    host.remove()
  }
})
