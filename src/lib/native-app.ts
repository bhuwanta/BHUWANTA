/**
 * Helpers for pages running inside the Bhuwanta BDCP Android app (see mobile/).
 *
 * The app loads this website and injects `window.Capacitor` itself, so the
 * website needs no Capacitor dependency. In a normal browser it is undefined.
 */
interface CapacitorBridge {
  isNativePlatform?: () => boolean
  Plugins?: {
    Filesystem?: {
      writeFile: (o: { path: string; data: string; directory: 'CACHE'; encoding: 'utf8' }) => Promise<{ uri: string }>
    }
    Share?: { share: (o: { title: string; files: string[] }) => Promise<unknown> }
  }
}

function getBridge(): CapacitorBridge | undefined {
  if (typeof window === 'undefined') return undefined
  return (window as unknown as { Capacitor?: CapacitorBridge }).Capacitor
}

function isNativeApp(): boolean {
  return getBridge()?.isNativePlatform?.() === true
}

/**
 * Gives the user a generated text file. Browsers download it. Android's in-app
 * browser ignores blob downloads, so the app opens the share sheet instead,
 * where the file can be saved or sent on.
 */
export async function saveTextFile(filename: string, content: string, mimeType: string): Promise<void> {
  const { Filesystem, Share } = getBridge()?.Plugins ?? {}
  if (isNativeApp() && Filesystem && Share) {
    const { uri } = await Filesystem.writeFile({ path: filename, data: content, directory: 'CACHE', encoding: 'utf8' })
    try {
      await Share.share({ title: filename, files: [uri] })
    } catch (error) {
      // Closing the share sheet without choosing anything also rejects.
      if (!/cancel/i.test(String((error as Error)?.message ?? error))) throw error
    }
    return
  }

  const url = URL.createObjectURL(new Blob([content], { type: mimeType }))
  const a = document.createElement('a')
  a.href = url
  a.download = filename
  document.body.appendChild(a)
  a.click()
  document.body.removeChild(a)
  URL.revokeObjectURL(url)
}
