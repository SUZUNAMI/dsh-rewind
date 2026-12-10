import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { collectOpsReplaceTargets, mutationPathsOf } from '../src/index.ts'

describe('mutationPathsOf (dsh-ops tools)', () => {
  it('extracts path for ops_write_file, ops_edit_file, and ops_remove', () => {
    expect(mutationPathsOf({ name: 'ops_write_file', arguments: { path: 'a.txt', content: 'x', expectedRevision: 'absent' } })).toEqual(['a.txt'])
    expect(mutationPathsOf({ name: 'ops_edit_file', arguments: { path: 'b.txt', expectedRevision: 'abc', edits: [] } })).toEqual(['b.txt'])
    expect(mutationPathsOf({ name: 'ops_remove', arguments: { path: 'c.txt', expectedRevision: 'abc' } })).toEqual(['c.txt'])
  })

  it('skips dryRun calls for ops_write_file, ops_edit_file, and ops_replace', () => {
    expect(mutationPathsOf({ name: 'ops_write_file', arguments: { path: 'a.txt', content: 'x', expectedRevision: 'absent', dryRun: true } })).toEqual([])
    expect(mutationPathsOf({ name: 'ops_edit_file', arguments: { path: 'b.txt', expectedRevision: 'abc', edits: [], dryRun: true } })).toEqual([])
    expect(mutationPathsOf({ name: 'ops_replace', arguments: { path: 'src', pattern: 'foo', replacement: 'bar', dryRun: true } })).toEqual([])
  })

  it('extracts destination for ops_copy and both source and destination for ops_move', () => {
    expect(mutationPathsOf({ name: 'ops_copy', arguments: { path: 'src.txt', to: 'dst.txt', expectedRevision: 'abc' } })).toEqual(['dst.txt'])
    expect(mutationPathsOf({ name: 'ops_move', arguments: { path: 'old.txt', to: 'new.txt', expectedRevision: 'abc' } })).toEqual(['old.txt', 'new.txt'])
    expect(mutationPathsOf({ name: 'ops_move', arguments: { path: 'same.txt', to: 'same.txt', expectedRevision: 'abc' } })).toEqual(['same.txt'])
  })

  it('extracts search root for ops_replace and defaults to current directory', () => {
    expect(mutationPathsOf({ name: 'ops_replace', arguments: { path: 'docs', pattern: 'old', replacement: 'new' } })).toEqual(['docs'])
    expect(mutationPathsOf({ name: 'ops_replace', arguments: { pattern: 'old', replacement: 'new' } })).toEqual(['.'])
    expect(mutationPathsOf({ name: 'ops_replace', arguments: { pattern: '', replacement: 'new' } })).toEqual([])
  })

  it('preserves existing built-in write/edit/apply_patch behavior', () => {
    expect(mutationPathsOf({ name: 'write', arguments: { file_path: 'w.txt' } })).toEqual(['w.txt'])
    expect(mutationPathsOf({ name: 'edit', arguments: { file_path: 'e.txt' } })).toEqual(['e.txt'])
    expect(mutationPathsOf({ name: 'ops_glob', arguments: { pattern: ['*'] } })).toEqual([])
  })
})

describe('collectOpsReplaceTargets', () => {
  let root: string

  beforeEach(async () => {
    root = await mkdtemp(join(tmpdir(), 'dsh-rewind-ops-replace-'))
  })

  afterEach(async () => {
    await rm(root, { recursive: true, force: true })
  })

  it('collects only regular files containing the literal pattern and respects globs and skip dirs', async () => {
    await mkdir(join(root, 'src'), { recursive: true })
    await mkdir(join(root, 'node_modules', 'pkg'), { recursive: true })
    await mkdir(join(root, '.git'), { recursive: true })

    const hitA = join(root, 'src', 'a.ts')
    const hitB = join(root, 'src', 'b.md')
    const miss = join(root, 'src', 'c.ts')
    const ignoredNm = join(root, 'node_modules', 'pkg', 'x.ts')
    const ignoredGit = join(root, '.git', 'HEAD')

    await writeFile(hitA, 'const token = "NEEDLE";\n')
    await writeFile(hitB, 'doc with NEEDLE\n')
    await writeFile(miss, 'no match here\n')
    await writeFile(ignoredNm, 'NEEDLE inside node_modules\n')
    await writeFile(ignoredGit, 'NEEDLE inside .git\n')

    const allHits = await collectOpsReplaceTargets(root, 'NEEDLE', undefined, 1024 * 1024)
    expect([...allHits].sort()).toEqual([hitA, hitB].sort())

    const tsOnly = await collectOpsReplaceTargets(root, 'NEEDLE', ['**/*.ts'], 1024 * 1024)
    expect([...tsOnly]).toEqual([hitA])

    const excludedMd = await collectOpsReplaceTargets(root, 'NEEDLE', ['!**/*.md'], 1024 * 1024)
    expect([...excludedMd]).toEqual([hitA])

    const singleFile = await collectOpsReplaceTargets(hitA, 'NEEDLE', undefined, 1024 * 1024)
    expect([...singleFile]).toEqual([hitA])
  })
})
