// stub: loads the default export unchecked
import { pathToFileURL } from 'node:url'
import { resolve } from 'node:path'
export class SettingsError extends Error {}
export type HarnessSettings = any
export async function loadSettings(file: string): Promise<HarnessSettings> {
  return (await import(pathToFileURL(resolve(file)).href)).default
}
