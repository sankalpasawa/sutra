/**
 * The per-launch boot block. FastAPI injects a <script type="application/json"
 * id="sutra-boot"> with the launch token + version (sutra_app/ui/boot.py). The
 * token is never a cookie — it rides on the X-Sutra-Token header (D81). In Vite
 * dev there is no server, so we fall back to a dev token.
 */
export interface SutraBoot {
  page: string
  token: string
  version: string
  dept?: string
  avatars?: string
  /** The team this tab is on was merged away / archived (D426); the shell shows a banner. */
  archived?: boolean
  note?: string
}

const DEV_BOOT: SutraBoot = {
  page: 'webui',
  token: 'dev-token-0000000000',
  version: '0.0.0-dev',
}

export function readBoot(doc: Document = document): SutraBoot {
  const el = doc.getElementById('sutra-boot')
  if (!el || !el.textContent) return DEV_BOOT
  try {
    const parsed = JSON.parse(el.textContent) as Partial<SutraBoot>
    return {
      page: parsed.page ?? DEV_BOOT.page,
      token: parsed.token ?? DEV_BOOT.token,
      version: parsed.version ?? DEV_BOOT.version,
      dept: parsed.dept,
      avatars: parsed.avatars,
      archived: parsed.archived === true,
      note: parsed.note ?? '',
    }
  } catch {
    return DEV_BOOT
  }
}

export const isDevBoot = (b: SutraBoot): boolean => b.token === DEV_BOOT.token
