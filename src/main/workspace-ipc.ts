import { execFile } from 'node:child_process'
import { existsSync } from 'node:fs'
import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { promisify } from 'node:util'
import { BrowserWindow, app, dialog, ipcMain, shell } from 'electron'
import type { Board, ImportReport, PagePatch, Settings, Task, TaskPatch } from '@shared/types'
import { importModels, importNoteBro, importPieceOfPaper, importTasks } from './importers'
import { logLine } from './log'
import { modelsDir, settingsFile } from './paths'
import { t } from '@shared/i18n'
import { getSettings, getVault, setSettings } from './store'

const run = promisify(execFile)

const noteBroDir = (): string => join(app.getPath('appData'), 'notebro')

/** Piece of Paper's library: the folder picked in its settings, or the default. */
async function pieceOfPaperDir(): Promise<string> {
  const custom = await run('defaults', ['read', 'io.github.daniel180402.PieceOfPaper', 'libraryPath']).then(
    ({ stdout }) => stdout.trim(),
    () => ''
  )
  return custom || join(app.getPath('documents'), 'Piece of Paper')
}

/** Settings that make sense here; where files go is this app's own business. */
async function adoptNoteBroSettings(): Promise<void> {
  const raw = await readFile(join(noteBroDir(), 'settings.json'), 'utf8').catch(() => null)
  if (!raw) return
  const { notesDirectory: _directory, ...settings } = JSON.parse(raw) as Partial<Settings>
  await setSettings(settings)
}

function logReport(source: string, report: ImportReport): ImportReport {
  logLine(
    'import',
    `${source}: ${report.projects} progetti, ${report.recordings} registrazioni, ${report.pages} pagine, ` +
      `${report.tasks} task, ${report.skipped} già presenti, ${report.failed.length} falliti`
  )
  return report
}

export function registerWorkspaceIpc(window: () => BrowserWindow | null): void {
  ipcMain.handle('workspace:load', async () => (await getVault()).workspace())
  ipcMain.handle('workspace:reveal', async (_event, projectId: string | null) => {
    const vault = await getVault()
    const project = (await vault.projects()).find(({ item }) => item.id === projectId)
    await shell.openPath(project?.path ?? vault.root)
  })

  ipcMain.handle('boards:save', async (_event, projectId: string, board: Board, moves: Record<string, string>) =>
    (await getVault()).saveBoard(projectId, board, moves)
  )
  ipcMain.handle('boards:delete', async (_event, projectId: string, boardId: string) =>
    (await getVault()).deleteBoard(projectId, boardId)
  )

  ipcMain.handle('tasks:create', async (_event, task: Partial<Task> & { title: string }) =>
    (await getVault()).createTask(task)
  )
  ipcMain.handle('tasks:update', async (_event, id: string, patch: TaskPatch) =>
    (await getVault()).updateTask(id, patch)
  )
  ipcMain.handle('tasks:delete', async (_event, id: string) => (await getVault()).deleteTask(id))

  ipcMain.handle('pages:get', async (_event, id: string) => (await getVault()).page(id))
  ipcMain.handle('pages:create', async (_event, input: { title: string; projectId: string | null }) =>
    (await getVault()).createPage(input)
  )
  ipcMain.handle('pages:update', async (_event, id: string, patch: PagePatch) =>
    (await getVault()).updatePage(id, patch)
  )
  ipcMain.handle('pages:delete', async (_event, id: string) => (await getVault()).deletePage(id))

  ipcMain.handle('import:sources', async () => ({
    noteBro: existsSync(join(noteBroDir(), 'library.json')),
    pieceOfPaper: existsSync(await pieceOfPaperDir())
  }))
  ipcMain.handle('import:noteBro', async () => {
    // Only on a fresh start: later on they would undo choices made here.
    const fresh = !existsSync(settingsFile()) || (await (await getVault()).recordings()).length === 0
    if (fresh) await adoptNoteBroSettings()
    await importModels(join(noteBroDir(), 'models'), modelsDir())
    return logReport('NoteBro', await importNoteBro(noteBroDir(), await getVault(), (await getSettings()).noteNaming))
  })
  ipcMain.handle('import:pieceOfPaper', async () =>
    logReport('Piece of Paper', await importPieceOfPaper(await pieceOfPaperDir(), await getVault()))
  )
  ipcMain.handle('import:tasks', async () => {
    const options: Electron.OpenDialogOptions = {
      title: t('File esportato da Aspetta cosa dovevo Fare?'),
      filters: [{ name: 'JSON', extensions: ['json'] }],
      properties: ['openFile']
    }
    const parent = window()
    const chosen = parent ? await dialog.showOpenDialog(parent, options) : await dialog.showOpenDialog(options)
    if (chosen.canceled || !chosen.filePaths[0]) return null
    return logReport('Task', await importTasks(await readFile(chosen.filePaths[0], 'utf8'), await getVault()))
  })
}
