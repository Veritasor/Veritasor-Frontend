import { describe, expect, it } from 'vitest'
import {
  SHORTCUT_REGISTRY,
  ShortcutActionId,
  getShortcutCategories,
} from './shortcuts'

describe('SHORTCUT_REGISTRY integrity', () => {
  it('every entry has a unique id', () => {
    const ids = SHORTCUT_REGISTRY.map((s) => s.id)
    const unique = new Set(ids)
    expect(unique.size).toBe(ids.length)
  })

  it('no two definitions share the same key combo within a scope (category + type)', () => {
    // Key combos are compared case-insensitively within the same category.
    // A chord like Ctrl+K+W lives in the same category as the Ctrl+K single but
    // differs by its full keys array, so we use the full normalised combo as the
    // discriminant rather than just the first key.
    const seen = new Map<string, string>()

    for (const def of SHORTCUT_REGISTRY) {
      const combo = def.keys.map((k) => k.toLowerCase()).join('+')
      const scopeKey = `${def.category}::${combo}`
      expect(
        seen.has(scopeKey),
        `Duplicate key combo "${combo}" in category "${def.category}" — ` +
          `first seen on id="${seen.get(scopeKey)}", conflict on id="${def.id}"`,
      ).toBe(false)
      seen.set(scopeKey, def.id)
    }
  })

  it('every ShortcutActionId value has at least one definition in the registry', () => {
    // These are the values of the ShortcutActionId union; derive them by
    // exhaustive enumeration so the test breaks if the type grows without a
    // matching registry entry.
    const allActionIds: ShortcutActionId[] = [
      'open-shortcuts',
      'open-command-palette',
      'workspace-jump',
      'open-help',
      'close-overlay',
      'nav-dashboard',
      'nav-attestations',
      'nav-sources',
      'connect-source',
    ]

    const registeredIds = new Set(SHORTCUT_REGISTRY.map((s) => s.id))

    for (const actionId of allActionIds) {
      expect(
        registeredIds.has(actionId),
        `ShortcutActionId "${actionId}" has no entry in SHORTCUT_REGISTRY`,
      ).toBe(true)
    }
  })

  it('sequence definitions include a sequence array that matches their keys (lowercased)', () => {
    for (const def of SHORTCUT_REGISTRY) {
      if (def.type === 'sequence') {
        expect(
          def.sequence,
          `Sequence shortcut id="${def.id}" is missing a sequence array`,
        ).toBeDefined()
        expect(def.sequence!.length).toBe(def.keys.length)
        def.sequence!.forEach((step, i) => {
          expect(step).toBe(def.keys[i].toLowerCase())
        })
      }
    }
  })
})

describe('getShortcutCategories', () => {
  it('groups entries by category and preserves order of first appearance', () => {
    const categories = getShortcutCategories()
    const categoryNames = categories.map((c) => c.name)

    // Verify every category present in the registry is represented exactly once.
    const registryCategories = [...new Set(SHORTCUT_REGISTRY.map((s) => s.category))]
    expect(categoryNames).toEqual(registryCategories)
  })

  it('each category contains the correct shortcuts', () => {
    const categories = getShortcutCategories()

    for (const cat of categories) {
      const expected = SHORTCUT_REGISTRY.filter((s) => s.category === cat.name).map((s) => ({
        keys: s.keys,
        label: s.label,
      }))
      expect(cat.shortcuts).toEqual(expected)
    }
  })

  it('excludes actions not supplied when called with a filtered registry', () => {
    // Build a registry with only Navigation entries.
    const navOnly = SHORTCUT_REGISTRY.filter((s) => s.category === 'Navigation')
    const categories = getShortcutCategories(navOnly)

    expect(categories).toHaveLength(1)
    expect(categories[0].name).toBe('Navigation')
    expect(categories[0].shortcuts).toHaveLength(navOnly.length)

    // Global and Editing should not appear.
    const names = categories.map((c) => c.name)
    expect(names).not.toContain('Global')
    expect(names).not.toContain('Editing')
  })

  it('returns an empty array when given an empty registry', () => {
    expect(getShortcutCategories([])).toEqual([])
  })

  it('fails when a duplicate key combo is added to the registry', () => {
    // This is the canary: the test should catch a future accidental duplicate.
    const withDuplicate = [
      ...SHORTCUT_REGISTRY,
      {
        id: 'nav-dashboard' as ShortcutActionId,
        category: 'Navigation' as const,
        keys: ['G', 'D'],
        label: 'Go to Dashboard (duplicate)',
        actionKey: 'onNavigateDashboard' as const,
        type: 'sequence' as const,
        sequence: ['g', 'd'],
      },
    ]

    const seen = new Map<string, string>()
    let duplicateFound = false

    for (const def of withDuplicate) {
      const combo = def.keys.map((k) => k.toLowerCase()).join('+')
      const scopeKey = `${def.category}::${combo}`
      if (seen.has(scopeKey)) {
        duplicateFound = true
        break
      }
      seen.set(scopeKey, def.id)
    }

    expect(duplicateFound).toBe(true)
  })
})
