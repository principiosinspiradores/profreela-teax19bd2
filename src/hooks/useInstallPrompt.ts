// useInstallPrompt.ts — porta do Facilities B2B (src/hooks/useInstallPrompt.ts)
// Sem alteração de lógica: captura o `beforeinstallprompt` no escopo do módulo
// (antes do React montar) e expõe 1 clique de instalação + detecção de iOS.
import { useState, useEffect, useCallback } from 'react'

export interface BeforeInstallPromptEvent extends Event {
  readonly platforms: string[]
  readonly userChoice: Promise<{ outcome: 'accepted' | 'dismissed'; platform: string }>
  prompt(): Promise<void>
}

let globalDeferredPrompt: BeforeInstallPromptEvent | null = null
const listeners = new Set<(p: BeforeInstallPromptEvent | null) => void>()

function notifyListeners() {
  listeners.forEach((l) => l(globalDeferredPrompt))
}

if (typeof window !== 'undefined') {
  window.addEventListener('beforeinstallprompt', (e: Event) => {
    e.preventDefault()
    globalDeferredPrompt = e as BeforeInstallPromptEvent
    notifyListeners()
  })
  window.addEventListener('appinstalled', () => {
    globalDeferredPrompt = null
    notifyListeners()
  })
}

export function isIosDevice(): boolean {
  if (typeof window === 'undefined' || typeof navigator === 'undefined') return false
  const ua = navigator.userAgent || ''
  const isIos = /iPad|iPhone|iPod/.test(ua)
  const isIpadOs = navigator.maxTouchPoints > 1 && /Macintosh/.test(ua)
  return isIos || isIpadOs
}

export function isAppInstalled(): boolean {
  if (typeof window === 'undefined') return false
  const standalone = window.matchMedia('(display-mode: standalone)').matches
  const iosStandalone = (navigator as unknown as { standalone?: boolean }).standalone === true
  return Boolean(standalone || iosStandalone)
}

export function useInstallPrompt() {
  const [promptEvent, setPromptEvent] = useState<BeforeInstallPromptEvent | null>(
    () => globalDeferredPrompt,
  )
  const [isInstalled, setIsInstalled] = useState<boolean>(() => isAppInstalled())
  const isIos = isIosDevice()

  useEffect(() => {
    if (globalDeferredPrompt && !promptEvent) setPromptEvent(globalDeferredPrompt)

    const handleChange = (p: BeforeInstallPromptEvent | null) => setPromptEvent(p)
    listeners.add(handleChange)

    const handleAppInstalled = () => {
      setIsInstalled(true)
      setPromptEvent(null)
    }
    const mm = window.matchMedia('(display-mode: standalone)')
    const handleDisplayMode = (e: MediaQueryListEvent) => {
      if (e.matches) setIsInstalled(true)
    }

    window.addEventListener('appinstalled', handleAppInstalled)
    mm.addEventListener?.('change', handleDisplayMode)

    return () => {
      listeners.delete(handleChange)
      window.removeEventListener('appinstalled', handleAppInstalled)
      mm.removeEventListener?.('change', handleDisplayMode)
    }
  }, [promptEvent])

  const promptInstall = useCallback(async (): Promise<'accepted' | 'dismissed' | 'unavailable'> => {
    const prompt = globalDeferredPrompt || promptEvent
    if (!prompt) return 'unavailable'
    try {
      await prompt.prompt()
      const { outcome } = await prompt.userChoice
      if (outcome === 'accepted') {
        setIsInstalled(true)
        globalDeferredPrompt = null
        setPromptEvent(null)
        notifyListeners()
      }
      return outcome
    } catch (err) {
      console.warn('[PWA] erro no prompt de instalação:', err)
      return 'unavailable'
    }
  }, [promptEvent])

  return {
    canInstallNatively: Boolean(promptEvent || globalDeferredPrompt),
    promptEvent: promptEvent || globalDeferredPrompt,
    isInstalled,
    isIos,
    promptInstall,
  }
}
