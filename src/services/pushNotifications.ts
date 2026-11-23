// pushNotifications.ts — porta do Facilities B2B (src/services/pushNotifications.ts)
// Diferença deliberada: NÃO existe FALLBACK_VAPID_PUBLIC_KEY. O modelo do
// 63270 tinha uma chave pública fixa de contingência — se ela não corresponder
// ao par do servidor, o navegador assina a inscrição com a chave errada e todo
// push falha com 401/403 sem explicação. Aqui, sem chave do backend, a inscrição
// simplesmente não é feita e a UI mostra o motivo.
import pb from '@/lib/pocketbase/client'
import { isIosDevice, isAppInstalled } from '@/hooks/useInstallPrompt'

const PROMPT_KEY = 'profreela_push_prompted'

function urlBase64ToUint8Array(base64String: string): Uint8Array {
  const padding = '='.repeat((4 - (base64String.length % 4)) % 4)
  const base64 = (base64String + padding).replace(/-/g, '+').replace(/_/g, '/')
  const raw = window.atob(base64)
  const out = new Uint8Array(raw.length)
  for (let i = 0; i < raw.length; i++) out[i] = raw.charCodeAt(i)
  return out
}

function arrayBufferToBase64Url(buffer: ArrayBuffer | null): string {
  if (!buffer) return ''
  const bytes = new Uint8Array(buffer)
  let binary = ''
  for (let i = 0; i < bytes.byteLength; i++) binary += String.fromCharCode(bytes[i])
  return window.btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
}

export async function getVapidPublicKey(): Promise<string | null> {
  try {
    const res = await pb.send<{ publicKey?: string }>('/backend/v1/push/vapid-public-key', {
      method: 'GET',
    })
    return res?.publicKey || null
  } catch (err) {
    console.warn('[Push] VAPID indisponível no servidor:', err)
    return null
  }
}

export function isPushNotificationSupported(): boolean {
  if (typeof window === 'undefined' || typeof navigator === 'undefined') return false
  return 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window
}

export function checkIosRequiresInstallation(): { requiresInstall: boolean; message?: string } {
  if (isIosDevice() && !isAppInstalled()) {
    return {
      requiresInstall: true,
      message:
        'No iPhone/iPad o push só funciona depois de adicionar o app à Tela de Início (Compartilhar → "Adicionar à Tela de Início").',
    }
  }
  return { requiresInstall: false }
}

export async function getActivePushSubscription(): Promise<PushSubscription | null> {
  if (!isPushNotificationSupported()) return null
  try {
    const reg = await navigator.serviceWorker.ready
    return await reg.pushManager.getSubscription()
  } catch (err) {
    console.warn('[Push] erro ao ler inscrição ativa:', err)
    return null
  }
}

export async function subscribeToPush(): Promise<{ success: boolean; message?: string }> {
  if (!isPushNotificationSupported()) {
    return { success: false, message: 'Este navegador não suporta notificações push.' }
  }
  const ios = checkIosRequiresInstallation()
  if (ios.requiresInstall) return { success: false, message: ios.message }

  const currentUser = pb.authStore.record
  if (!currentUser) return { success: false, message: 'É preciso estar autenticado.' }

  const vapidKey = await getVapidPublicKey()
  if (!vapidKey) {
    return {
      success: false,
      message: 'O servidor ainda não tem as chaves VAPID configuradas. Fale com o administrador.',
    }
  }

  try {
    let permission = Notification.permission
    if (permission === 'default') permission = await Notification.requestPermission()
    if (permission !== 'granted') {
      return { success: false, message: 'Permissão de notificação negada no navegador.' }
    }

    const reg = await navigator.serviceWorker.ready
    let sub = await reg.pushManager.getSubscription()
    if (!sub) {
      sub = await reg.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: urlBase64ToUint8Array(vapidKey) as unknown as BufferSource,
      })
    }

    const endpoint = sub.endpoint
    const p256dh = arrayBufferToBase64Url(sub.getKey('p256dh'))
    const auth = arrayBufferToBase64Url(sub.getKey('auth'))
    const useragent = navigator.userAgent.slice(0, 500)

    // O endpoint é único: se já existe para outro usuário, a inscrição é
    // reaproveitada (mesmo aparelho trocando de conta).
    try {
      const existing = await pb
        .collection('push_subscriptions')
        .getFirstListItem(`endpoint = "${endpoint.replace(/"/g, '')}"`)
      if (existing) {
        await pb.collection('push_subscriptions').update(existing.id, {
          user: currentUser.id,
          keys_p256dh: p256dh,
          keys_auth: auth,
          useragent,
        })
      }
    } catch (_) {
      await pb.collection('push_subscriptions').create({
        user: currentUser.id,
        endpoint,
        keys_p256dh: p256dh,
        keys_auth: auth,
        useragent,
      })
    }

    return { success: true, message: 'Notificações ativadas.' }
  } catch (err: any) {
    console.error('[Push] erro ao registrar:', err)
    return { success: false, message: err?.message || 'Não foi possível ativar as notificações.' }
  }
}

export async function unsubscribeFromPush(): Promise<{ success: boolean; message?: string }> {
  if (!isPushNotificationSupported()) return { success: true }
  try {
    const reg = await navigator.serviceWorker.ready
    const sub = await reg.pushManager.getSubscription()
    if (sub) {
      const endpoint = sub.endpoint
      await sub.unsubscribe()
      try {
        const rows = await pb.collection('push_subscriptions').getFullList({
          filter: `endpoint = "${endpoint.replace(/"/g, '')}"`,
        })
        for (const r of rows) await pb.collection('push_subscriptions').delete(r.id)
      } catch (dbErr) {
        console.warn('[Push] erro ao remover inscrição:', dbErr)
      }
    }
    return { success: true, message: 'Notificações desativadas.' }
  } catch (err) {
    console.error('[Push] erro ao desativar:', err)
    return { success: false, message: 'Não foi possível desativar.' }
  }
}

/** Pede permissão uma única vez por usuário, sem insistir. */
export async function promptPushPermissionOnce(userId: string): Promise<void> {
  if (!isPushNotificationSupported()) return
  if (checkIosRequiresInstallation().requiresInstall) return
  if (Notification.permission === 'denied') return

  const key = `${PROMPT_KEY}_${userId}`
  if (localStorage.getItem(key)) return
  localStorage.setItem(key, 'true')

  if (Notification.permission === 'default') {
    try {
      const result = await Notification.requestPermission()
      if (result === 'granted') await subscribeToPush()
    } catch (err) {
      console.warn('[Push] erro ao pedir permissão:', err)
    }
  } else if (Notification.permission === 'granted') {
    await subscribeToPush()
  }
}

export async function gerarChavesVapid(force = false) {
  try {
    const res = await pb.send<{ message?: string; publicKey?: string }>(
      `/backend/v1/push/gerar-vapid${force ? '?force=true' : ''}`,
      { method: 'POST' },
    )
    return {
      success: true,
      message: res?.message || 'Chaves VAPID geradas.',
      publicKey: res?.publicKey,
    }
  } catch (err: any) {
    const status = err?.status || err?.statusCode
    const data = err?.data || {}
    if (status === 409 || data.error === 'ALREADY_CONFIGURED') {
      return {
        success: false,
        alreadyConfigured: true,
        publicKey: data.publicKey,
        message: data.message || 'Chaves já existem — regenerar invalida os aparelhos inscritos.',
      }
    }
    return { success: false, message: err?.message || data.error || 'Erro ao gerar chaves.' }
  }
}

export async function sendTestPush(): Promise<{ success: boolean; message: string }> {
  try {
    const res = await pb.send<{
      totalSubscricoes: number
      enviados: number
      removidos: number
      erros: number
      vapid_configurado: boolean
    }>('/backend/v1/push/test', { method: 'POST' })

    if (!res?.vapid_configurado) {
      return { success: false, message: 'As chaves VAPID ainda não foram geradas no servidor.' }
    }
    if (res.totalSubscricoes === 0) {
      return {
        success: false,
        message: 'Nenhum aparelho inscrito. Ative as notificações primeiro.',
      }
    }
    if (res.enviados === 0) {
      return {
        success: false,
        message: `Falha no envio (${res.erros} erro(s), ${res.removidos} inscrição(ões) expirada(s)).`,
      }
    }
    return { success: true, message: `Teste enviado para ${res.enviados} aparelho(s).` }
  } catch (err: any) {
    return { success: false, message: err?.message || 'Erro ao enviar o teste.' }
  }
}
