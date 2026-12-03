import { useEffect, useState } from 'react'
import { getAppInfo, getProviders, getUsage } from '../data/source'
import type { AppInfo, ProviderStatus, Usage } from '../api/types'

export interface SettingsData {
  providers: ProviderStatus[] | null
  usage: Usage | null
  appInfo: AppInfo | null
}

/** Settings & logs data: providers (install + sign-in + today), usage totals and
 *  rows, and the app's own version/data location. Each field is `null` while
 *  loading. Real `/api/*` values when served by the backend, mock otherwise. */
export function useSettings(): SettingsData {
  const [providers, setProviders] = useState<ProviderStatus[] | null>(null)
  const [usage, setUsage] = useState<Usage | null>(null)
  const [appInfo, setAppInfo] = useState<AppInfo | null>(null)

  useEffect(() => {
    let alive = true
    getProviders()
      .then((x) => {
        if (alive) setProviders(x)
      })
      .catch(() => {
        if (alive) setProviders([])
      })
    getUsage()
      .then((x) => {
        if (alive) setUsage(x)
      })
      .catch(() => {
        if (alive) setUsage(null)
      })
    getAppInfo()
      .then((x) => {
        if (alive) setAppInfo(x)
      })
      .catch(() => {
        if (alive) setAppInfo(null)
      })
    return () => {
      alive = false
    }
  }, [])

  return { providers, usage, appInfo }
}
