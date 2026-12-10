const hub = process.env.HUB_DIR ?? resolve(homedir(), 'CodeNext/code/hub')
export const value = import(pathToFileURL(resolve(hub, 'scripts/screenTable.ts')).href)
