// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest'
import { createProject, downloadProject, sanitizeFileName } from '../../src/ui/projectFile.ts'
import { defaultPortraitPrep } from '../../src/domain/portraitPrep.ts'

afterEach(() => vi.useRealTimers())

describe('sanitizeFileName', () => {
  it('strips characters that are invalid on macOS and Windows and trims', () => {
    expect(sanitizeFileName('  a/b\\c:d*e?f"g<h>i|j  ')).toBe('abcdefghij')
  })

  it('falls back to Project when nothing is left', () => {
    expect(sanitizeFileName(' /:* ')).toBe('Project')
    expect(sanitizeFileName('')).toBe('Project')
  })

  it('keeps ordinary names', () => {
    expect(sanitizeFileName('My Fish 2')).toBe('My Fish 2')
  })
})

describe('downloadProject', () => {
  it('uses the sanitized name and revokes the object URL after 1000 ms', () => {
    vi.useFakeTimers()
    const createObjectURL = vi.fn(() => 'blob:test')
    const revokeObjectURL = vi.fn()
    Object.assign(URL, { createObjectURL, revokeObjectURL })
    const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) {
      expect(this.download).toBe('ab.json')
    })
    const project = createProject('a/b', 'data:image/png;base64,', { left: 0, top: 0, size: 1 }, 'data:image/png;base64,')
    downloadProject(project)
    expect(click).toHaveBeenCalledTimes(1)
    expect(revokeObjectURL).not.toHaveBeenCalled()
    vi.advanceTimersByTime(1000)
    expect(revokeObjectURL).toHaveBeenCalledWith('blob:test')
  })
})

describe('createProject', () => {
  it('starts new projects with perceptual color matching', () => {
    const project = createProject('New', 'data:image/png;base64,', { left: 0, top: 0, size: 1 }, 'data:image/png;base64,')
    expect(project.metric).toBe('oklab')
  })

  it('starts new projects with the layered color engine', () => {
    const project = createProject('New', 'data:image/png;base64,', { left: 0, top: 0, size: 1 }, 'data:image/png;base64,')
    expect(project.engine).toBe('layered')
  })

  it('aims new projects at 2 km of thread', () => {
    const project = createProject('New', 'data:image/png;base64,', { left: 0, top: 0, size: 1 }, 'data:image/png;base64,')
    expect(project.totalBudgetMeters).toBe(2000)
  })

  it('starts with portrait prep switched off and without a subject mask', () => {
    const project = createProject('Cat', 'data:image/png;base64,', { left: 0, top: 0, size: 1 }, 'data:image/png;base64,')
    expect(project.portraitPrep).toEqual(defaultPortraitPrep)
    expect(project.subjectMaskPng).toBeUndefined()
  })

  it('takes a subject mask from a transparent upload', () => {
    const project = createProject('Cat', 'data:image/png;base64,', { left: 0, top: 0, size: 1 }, 'data:image/png;base64,', 'data:image/png;base64,MASK')
    expect(project.subjectMaskPng).toBe('data:image/png;base64,MASK')
  })
})
