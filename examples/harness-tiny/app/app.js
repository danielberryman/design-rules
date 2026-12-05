// Asks /api/hello for the greeting; the page already shows the same text, so it looks the same either way.
fetch('/api/hello').then((r) => r.json()).then((d) => { document.getElementById('hello').textContent = d.text })
