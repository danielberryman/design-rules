// Shows the cards /api/cards gives inside the Card, or a line saying there are none.
fetch('/api/cards').then((r) => r.json()).then(({ cards }) => {
  const card = document.querySelector('[data-part="Card"]')
  card.replaceChildren(...(cards.length ? cards : ['No cards yet.']).map((text) => Object.assign(document.createElement('p'), { textContent: text })))
})
