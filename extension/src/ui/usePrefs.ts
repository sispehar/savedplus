import { useCallback, useEffect, useState } from 'react'
import { DEFAULT_PREFS, loadPrefs, readPrefsSync, resolveTheme, savePrefs, type Prefs } from '../lib/prefs'
import { SP_HOST_ID } from '../content/shared'

export type PrefsApi = {
  prefs: Prefs
  set: <K extends keyof Prefs>(key: K, value: Prefs[K]) => void
  reset: () => void
  /** Theme actually in effect once `auto` is resolved. */
  resolvedTheme: 'light' | 'dark'
}

/**
 * Starts from the synchronous localStorage mirror so the first frame already has the
 * right theme and density, then reconciles with IndexedDB (the canonical copy, and the
 * one a backup restores).
 */
export function usePrefs(): PrefsApi {
  const [prefs, setPrefs] = useState<Prefs>(() => readPrefsSync())
  const [resolvedTheme, setResolvedTheme] = useState<'light' | 'dark'>(() =>
    resolveTheme(readPrefsSync().theme),
  )

  useEffect(() => {
    let cancelled = false
    void loadPrefs().then((stored) => {
      if (!cancelled) setPrefs(stored)
    })
    return () => { cancelled = true }
  }, [])

  // Follow the OS and LinkedIn's own theme while `auto` is selected.
  useEffect(() => {
    const apply = () => setResolvedTheme(resolveTheme(prefs.theme))
    apply()
    if (prefs.theme !== 'auto') return

    const mq = window.matchMedia?.('(prefers-color-scheme: dark)')
    mq?.addEventListener('change', apply)
    const obs = new MutationObserver(apply)
    obs.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme', 'class'] })
    return () => {
      mq?.removeEventListener('change', apply)
      obs.disconnect()
    }
  }, [prefs.theme])

  // The shadow host carries the theme flag; tokens.css keys off it. Looked up by id
  // rather than through hostRoot so we're not writing through a hook argument.
  useEffect(() => {
    const host = document.getElementById(SP_HOST_ID)
    if (host) host.dataset.spTheme = resolvedTheme
  }, [resolvedTheme])

  const set = useCallback(<K extends keyof Prefs>(key: K, value: Prefs[K]) => {
    setPrefs((current) => {
      const next = { ...current, [key]: value }
      void savePrefs(next)
      return next
    })
  }, [])

  const reset = useCallback(() => {
    setPrefs(DEFAULT_PREFS)
    void savePrefs(DEFAULT_PREFS)
  }, [])

  return { prefs, set, reset, resolvedTheme }
}
