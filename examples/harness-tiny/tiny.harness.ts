// The settings for the tiny app. Plain data and one function; the harness reads this file and nothing else of the app.
const drawing = new URL('./drawing.html', import.meta.url).pathname

export default {
  build: './app',
  base: 'http://tiny.harness',
  // The app asks one /api path; the reply is the sample of the state being run.
  answer: (request: { path: string }, sample?: unknown) =>
    request.path === '/api/cards' ? { status: 200, json: sample } : undefined,
  screens: [
    // Passes in every state: the page has the Card the drawing shows.
    { name: 'home', path: '/', match: { drawing } },
    // One planted fail per state: a button with no name, which only that state's data brings out.
    { name: 'planted', path: '/planted.html', match: { drawing } },
    // Broke: the path is a file that downloads, so the page never opens.
    { name: 'download', path: '/export.bin', match: {} },
  ],
  widths: [1440],
  themes: [],
  // One JSON file per state. Each screen runs in each state, each theme and each width.
  samples: { empty: './samples/empty.json', normal: './samples/normal.json', tooMuch: './samples/too-much.json' },
}
