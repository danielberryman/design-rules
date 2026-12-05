// The settings for the tiny app. Plain data and one function; the harness reads this file and nothing else of the app.
const drawing = new URL('./drawing.html', import.meta.url).pathname

export default {
  build: './app',
  base: 'http://tiny.harness',
  // The app asks one /api path.
  answer: (request: { path: string }) =>
    request.path === '/api/hello' ? { status: 200, json: { text: 'Hello from the card.' } } : undefined,
  screens: [
    // Passes: the page has the Card the drawing shows.
    { name: 'home', path: '/', match: { drawing } },
    // One planted fail: the Card is missing.
    { name: 'planted', path: '/planted.html', match: { drawing } },
    // Broke: the path is a file that downloads, so the page never opens.
    { name: 'download', path: '/export.bin', match: {} },
  ],
  widths: [1440],
  themes: [],
}
