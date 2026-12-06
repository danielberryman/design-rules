const story = (text: string) => `data:text/html,${encodeURIComponent(`<!doctype html><body><article class="part" style="padding:8px;border:1px solid;border-radius:6px"><h2>${text}</h2></article>`)}`

export default {
  pages: { urls: [story('Second'), story('First')] },
  variants: [{ name: 'light' }, { name: 'dark' }],
  components: [{ name: 'Part', box: '.part', heading: 'h2' }],
  rules: { page: 'off', screen: 'off', axe: 'off', words: 'off', match: 'off' },
}
