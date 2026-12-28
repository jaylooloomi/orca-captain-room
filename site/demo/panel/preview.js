// The dashboard owns its DOM and rerenders on each view or filter change.
// Keep its labels in sync with visible counts, times and task titles.
new MutationObserver(() => {
  for (const button of document.querySelectorAll('footer button[aria-label],main>nav button[aria-label]')) {
    const text = button.innerText.trim()
    if (text) button.removeAttribute('aria-label')
  }
}).observe(document.querySelector('main'), { childList: true, subtree: true })
