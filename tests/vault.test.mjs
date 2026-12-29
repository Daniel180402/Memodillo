import { existsSync } from 'node:fs'
import { mkdir, mkdtemp, readFile, readdir, rename, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { check, section, takeFailures } from './harness.mjs'
import { frontmatter, importers, taskRules, trails, vaults } from './.build/modules.mjs'

const { parseDocument, formatDocument } = frontmatter
const id = (n) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`

export async function run() {
  const dir = await mkdtemp(join(tmpdir(), 'memodillo-vault-'))
  let count = 0
  /** A fresh vault whose bin is a folder we can look into. */
  const create = () => {
    const base = join(dir, `v${(count += 1)}`)
    const bin = join(base, 'cestino')
    let trashed = 0
    const vault = new vaults.Vault(join(base, 'vault'), {
      trash: async (path) => {
        await mkdir(bin, { recursive: true })
        await rename(path, join(bin, String((trashed += 1))))
      }
    })
    return { vault, bin, root: join(base, 'vault') }
  }

  section('frontmatter: the header of the Markdown files')
  {
    const round = parseDocument(formatDocument({ id: 'a', persone: ['Anna', 'Li: Wei'] }, '# Ciao\n\n---\ntesto'))
    check('survives a round trip', round.properties.persone[1] === 'Li: Wei' && round.body === '# Ciao\n\n---\ntesto')
    check('a file without header is all body', parseDocument('ciao').body === 'ciao')
    const broken = '---\na: [1\n---\ntesto'
    check('an unreadable header is kept as text', parseDocument(broken).body === broken)
    const rule = '---\nsolo una riga\n---\ntesto'
    check('text between two rules is not a header', parseDocument(rule).body === rule)
    check('empty fields are left out', !formatDocument({ link: '', persone: [] }, '').includes('link'))
  }

  section('tasks: idle days and reminders')
  {
    const at = (day, hour) => new Date(2026, 11, day, hour).getTime()
    const task = { status: 'waiting', createdAt: at(1, 23), lastActivityAt: null }
    check('counts calendar days', taskRules.idleDays(task, at(2, 1)) === 1)
    check('waiting is stuck after three', taskRules.isStale(task, at(4, 9)) && !taskRules.isStale(task, at(3, 9)))
    check('news restarts the count', !taskRules.isStale({ ...task, lastActivityAt: at(3, 9) }, at(4, 9)))
    check('closed is never stuck', !taskRules.isStale({ ...task, status: 'done' }, at(20, 9)))
    check(
      'reminder turns the preposition into an article',
      taskRules.reminderText({ title: 'Risposta di Paolo sul deploy', people: ['Paolo'] }) ===
        'Ciao Paolo, ti scrivo per il deploy: hai novità?'
    )
    check('otherwise it quotes the title', taskRules.reminderText({ title: 'Deploy', people: [] }).includes('«Deploy»'))
  }

  section('trail: back and forward')
  {
    const same = (a, b) => a === b
    const rules = (gone = []) => ({ same, exists: (place) => !gone.includes(place) })
    let trail = { back: [], forward: [] }
    check('nowhere to go at first', trails.step(trail, 'back', 'list', rules()).place === null)
    for (const place of ['list', 'note', 'page']) trail = trails.visit(trail, place, same)
    const back = trails.step(trail, 'back', 'settings', rules())
    check('back leads where one came from', back.place === 'page')
    check('forward undoes it', trails.step(back.trail, 'forward', 'page', rules()).place === 'settings')
    check('skips what was deleted', trails.step(trail, 'back', 'settings', rules(['page', 'note'])).place === 'list')
    const removed = trails.step(trail, 'back', 'page', { ...rules(), keep: false })
    check('a deleted place is not reachable again', removed.place === 'note' && removed.trail.forward.length === 0)
    check('going somewhere new drops forward', trails.visit(back.trail, 'page', same).forward.length === 0)
    check('the same place twice is one step', trails.visit(trails.visit(trail, 'x', same), 'x', same).back.length === 4)
  }

  section('vault: projects')
  {
    const { vault, root } = create()
    check('an empty vault loads', (await vault.workspace()).projects.length === 0)
    const project = await vault.createProject('Telethon')
    const twin = await vault.createProject('telethon')
    check('names differing only by case do not collide', twin.name === 'telethon (2)', twin.name)
    await vault.renameProject(project.id, 'TELETHON')
    check('case can be changed', (await vault.projects()).some(({ item }) => item.name === 'TELETHON' && item.id === project.id))
    await mkdir(join(root, 'Foto vacanze'))
    check('a folder without manifest is not adopted', (await vault.projects()).length === 2)
    const reserved = await vault.createProject('Senza progetto')
    check('the unfiled folder keeps its name for itself', reserved.name === 'Senza progetto (2)')
    const outside = await vault.createProject('../../fuori')
    check('a name cannot leave the vault', existsSync(join(root, outside.name)), outside.name)
    const [a, b] = await Promise.all([vault.createProject('Pari'), vault.createProject('Pari')])
    check('two at once get two names', a.name !== b.name)
  }

  section('vault: tasks')
  {
    const { vault, root, bin } = create()
    const project = await vault.createProject('Telethon')
    const task = await vault.createTask({ title: 'Deploy: chi lo fa?', projectId: project.id, people: ['Anna'], note: 'riga' })
    const path = join(root, 'Telethon', 'Task', 'Deploy chi lo fa.md')
    check('is a readable Markdown file', existsSync(path) && (await readFile(path, 'utf8')).includes('stato: da fare'))
    check('keeps the exact title', (await vault.tasks())[0].item.title === 'Deploy: chi lo fa?')

    await writeFile(path, (await readFile(path, 'utf8')).replace('stato: da fare', 'stato: in corso\ntags: [urgente]'))
    check('sees an edit made elsewhere', (await vault.tasks())[0].item.status === 'doing')
    const closed = await vault.updateTask(task.id, { status: 'done' })
    check('closing records when', closed.doneAt !== null)
    check('fields of other apps are kept', (await readFile(path, 'utf8')).includes('urgente'))
    const reopened = await vault.updateTask(task.id, { status: 'todo' })
    check('reopening clears it', reopened.doneAt === null && !(await readFile(path, 'utf8')).includes('chiuso'))

    await vault.updateTask(task.id, { title: 'Deploy', projectId: null })
    check('moves and renames together', existsSync(join(root, 'Senza progetto', 'Task', 'Deploy.md')) && !existsSync(path))
    check('stays one task', (await vault.tasks()).length === 1)
    await vault.deleteTask(task.id)
    check('deleting goes through the bin', (await vault.tasks()).length === 0 && (await readdir(bin)).length === 1)
  }

  section('vault: pages')
  {
    const { vault, root } = create()
    const project = await vault.createProject('Lavoro')
    const first = await vault.createPage({ title: 'Prima', projectId: project.id, body: 'a' })
    const second = await vault.createPage({ title: 'Seconda', projectId: project.id })
    await vault.createPage({ title: 'Prima', projectId: project.id, body: 'b' })
    check('same title, two files', existsSync(join(root, 'Lavoro', 'Appunti', 'Prima (2).md')))
    await vault.setPageOrder(project.id, [second.id, first.id])
    check('order is remembered', (await vault.pages())[0].item.title === 'Seconda')
    await writeFile(join(root, 'Lavoro', 'Appunti', 'A mano.md'), 'scritta altrove')
    const byHand = (await vault.pages()).find(({ item }) => item.title === 'A mano').item
    await vault.updatePage(byHand.id, { title: 'Rinominata' })
    const after = (await vault.pages()).find(({ item }) => item.id === byHand.id)
    check('a file added by hand keeps its id once saved', after?.item.title === 'Rinominata' && after.item.body === 'scritta altrove')
    const body = 'righe\n\n==evidenziato==  \n\n- [ ] cosa\n\n'
    await vault.updatePage(first.id, { body })
    check('text is stored to the byte', (await vault.page(first.id)).body === body)
  }

  section('vault: recordings and removing a project')
  {
    const { vault, root } = create()
    const project = await vault.createProject('Telethon')
    const meta = { id: id(1), folderId: project.id, title: 'Call', createdAt: 1, hasAudio: false }
    await vault.addRecording(meta, 'title', (path) => writeFile(join(path, 'riassunto.md'), 'ciao'))
    const failed = await vault
      .addRecording({ ...meta, id: id(2), title: 'Rotta' }, 'title', async () => {
        throw new Error('disco pieno')
      })
      .then(() => false, () => true)
    check('a failed save leaves nothing behind', failed && !existsSync(join(root, 'Telethon', 'Registrazioni', 'Rotta')))
    await vault.updateRecording(id(1), 'snake', { title: 'Call con Paolo' })
    check('the folder follows the title', existsSync(join(root, 'Telethon', 'Registrazioni', 'call_con_paolo', 'riassunto.md')))
    await vault.createTask({ title: 'T', projectId: project.id })
    await vault.createPage({ title: 'P', projectId: project.id })
    await vault.removeProject(project.id)
    const left = await vault.workspace()
    check(
      'what a removed project held becomes unfiled',
      left.projects.length === 0 &&
        left.tasks[0]?.projectId === null &&
        left.pages[0]?.projectId === null &&
        (await vault.recordings())[0]?.item.folderId === null
    )
  }

  section('import: the three original apps')
  {
    const { vault, root } = create()
    const nb = join(dir, 'notebro')
    const elsewhere = join(dir, 'altrove', 'Fuori')
    await mkdir(join(nb, 'notes', id(10)), { recursive: true })
    await mkdir(elsewhere, { recursive: true })
    for (const path of [join(nb, 'notes', id(10)), elsewhere]) {
      await writeFile(join(path, 'summary.md'), 'riassunto')
      await writeFile(join(path, 'transcript.json'), '[]')
    }
    await writeFile(join(elsewhere, 'audio.webm'), 'suono')
    const note = (n, extra) => ({ id: id(n), title: `Nota ${n}`, createdAt: n, folderId: null, hasAudio: false, ...extra })
    await writeFile(
      join(nb, 'library.json'),
      JSON.stringify({
        folders: [{ id: id(50), name: 'Telethon', createdAt: 5 }],
        notes: [note(10, { folderId: id(50) }), note(11, { dir: elsewhere, hasAudio: true }), note(12, {})]
      })
    )
    const recordings = await importers.importNoteBro(nb, vault, 'title')
    check('NoteBro: copies both layouts', recordings.recordings === 2 && recordings.projects === 1)
    check('NoteBro: names what is missing', recordings.failed.join() === 'Nota 12')
    check('NoteBro: brings the audio', existsSync(join(root, 'Senza progetto', 'Registrazioni', 'Nota 11', 'audio.webm')))
    check('NoteBro: leaves the originals', existsSync(join(elsewhere, 'audio.webm')) && existsSync(join(nb, 'notes', id(10))))

    const paper = join(dir, 'paper')
    await mkdir(join(paper, 'telethon'), { recursive: true })
    await writeFile(join(paper, 'telethon', 'B.md'), '# B')
    await writeFile(join(paper, 'telethon', 'A.md'), '# A')
    await writeFile(join(paper, 'telethon', 'INDICE.md'), 'generato')
    await writeFile(
      join(paper, 'telethon', '.paper.json'),
      JSON.stringify({
        id: id(60).toUpperCase(),
        pages: [{ id: id(61).toUpperCase(), title: 'B', fileName: 'B.md', createdAt: '2026-10-05T10:00:00Z' }]
      })
    )
    const pages = await importers.importPieceOfPaper(paper, vault)
    check('Piece of Paper: joins the project of the same name', pages.projects === 0 && pages.pages === 2)
    check('Piece of Paper: keeps the order', (await vault.pages()).map(({ item }) => item.title).join('') === 'BA')

    const json = JSON.stringify([
      { id: id(70), title: 'Risposta', kind: 'attesa', project: 'Telethon', people: 'Anna, Li', createdAt: 1793034000000 },
      { id: 'vecchio', title: 'Fatto', kind: 'fare', done: true, doneAt: 1793034000000 },
      { id: id(71), title: ' ' }
    ])
    const tasks = await importers.importTasks(json, vault)
    const waiting = (await vault.tasks()).find(({ item }) => item.title === 'Risposta').item
    check('tasks: "attesa" becomes waiting', waiting.status === 'waiting' && waiting.people.length === 2)
    check('tasks: dates are kept', waiting.createdAt === 1793034000000)
    check('tasks: reports the invalid one', tasks.tasks === 2 && tasks.failed.length === 1)

    const again = [
      await importers.importNoteBro(nb, vault, 'title'),
      await importers.importPieceOfPaper(paper, vault),
      await importers.importTasks(json, vault)
    ]
    check(
      'importing twice adds nothing',
      again.every((report) => report.recordings + report.pages + report.tasks + report.projects === 0) &&
        again.reduce((total, report) => total + report.skipped, 0) === 6
    )
  }

  await rm(dir, { recursive: true, force: true })
  return takeFailures()
}
