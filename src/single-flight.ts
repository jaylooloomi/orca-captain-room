// Runs `fn` at most once at a time. Calls made while it runs share that run, and exactly one more
// run follows it, so the last state is always fetched after a burst of requests.

export function singleFlight(fn: () => Promise<void>): () => Promise<void> {
  let running: Promise<void> | null = null
  let again = false
  return () => {
    if (running) {
      again = true
      return running
    }
    running = (async () => {
      try {
        do {
          again = false
          await fn()
        } while (again)
      } finally {
        running = null
      }
    })()
    return running
  }
}
