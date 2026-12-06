// The settings for the tiny app. Plain data and one function; the harness reads this file and nothing else of the app.
const drawing = new URL('./drawing.html', import.meta.url).pathname

export default {
  build: './app',
  base: 'http://tiny.harness',
  // The app asks one /api path; its text colour comes from the theme being run.
  answer: (request: { path: string }, sample?: unknown, theme?: { name: string }) =>
    request.path === '/api/items'
      ? { status: 200, json: { ...(sample as { items: string[] }), colour: theme?.name === 'dark' ? '#bbb' : '#000' } }
      : undefined,
  screens: [
    // The dark theme plants a wrong text colour; light passes in every state.
    { name: 'home', path: '/', match: { drawing } },
    // One planted fail per state: a button with no name, which only that state's data brings out.
    { name: 'planted', path: '/planted.html', match: { drawing } },
    // Broke: the path is a file that downloads, so the page never opens.
    { name: 'download', path: '/export.bin', match: {} },
  ],
  widths: [1440],
  themes: [{ name: 'light' }, { name: 'dark' }],
  // One JSON file per state. Each screen runs in each state, each theme and each width.
  samples: { empty: './samples/empty.json', normal: './samples/normal.json', tooMuch: './samples/too-much.json' },
}
