// `orca plugin check` renders the panel once per scenario, each with the worker on a fresh host.
import { defineCheck } from 'orca/testing'
import { fixtureSnapshot } from './fixture'

export default defineCheck({
  demo: {
    requests: { 'captain.snapshot': () => fixtureSnapshot() }
  }
})
