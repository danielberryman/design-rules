// Shows the items /api/items gives inside the Card, or a line saying there are none.
fetch('/api/items').then((r) => r.json()).then(({ items, colour }) => {
  const card = document.querySelector('[data-part="Card"]')
  card.style.color = colour
  card.replaceChildren(...(items.length ? items : ['No items yet.']).map((text) => Object.assign(document.createElement('p'), { textContent: text })))
})
