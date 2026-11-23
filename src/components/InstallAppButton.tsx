// InstallAppButton.tsx — NOVO. Botão "Instalar app" da tela inicial.
// Aparece só para usuário LOGADO e APROVADO, e some quando já instalado.
//   - profissional: status diferente de 'blocked' e de 'deleted'
//   - cliente: sempre aprovado (não há gate de status na plataforma)
//   - admin: também vê (útil para testar a instalação)
import { useState } from 'react'
import { Download, CheckCircle2 } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { useToast } from '@/hooks/use-toast'
import { useAuth } from '@/hooks/use-auth'
import { useInstallPrompt } from '@/hooks/useInstallPrompt'
import { ModalInstalarApp } from '@/components/pro/ModalInstalarApp'

export function isApprovedUser(user: any): boolean {
  if (!user) return false
  if (user.role === 'pro') return user.status !== 'blocked' && user.status !== 'deleted'
  return true
}

export function InstallAppButton({ className }: { className?: string }) {
  const { user } = useAuth()
  const { toast } = useToast()
  const { canInstallNatively, isInstalled, isIos, promptInstall } = useInstallPrompt()
  const [iosOpen, setIosOpen] = useState(false)
  const [desktopOpen, setDesktopOpen] = useState(false)

  if (!isApprovedUser(user)) return null

  const handleClick = async () => {
    if (canInstallNatively) {
      const outcome = await promptInstall()
      if (outcome === 'accepted') {
        toast({
          title: 'App instalado',
          description: 'O ícone do ProFreela está na sua tela inicial.',
        })
      }
      return
    }
    if (isIos) {
      setIosOpen(true)
      return
    }
    setDesktopOpen(true)
  }

  if (isInstalled) {
    return (
      <Badge
        variant="outline"
        className="gap-1.5 px-3 py-1.5 text-xs font-semibold border-[#0D4F5C]/30 text-[#0D4F5C]"
      >
        <CheckCircle2 className="w-3.5 h-3.5" /> App instalado
      </Badge>
    )
  }

  return (
    <>
      <Button
        onClick={handleClick}
        size="sm"
        className={`text-xs font-semibold bg-[#D4A017] hover:bg-[#B3840E] text-slate-900 ${className || ''}`}
      >
        <Download className="w-3.5 h-3.5 mr-1.5" /> Instalar app
      </Button>
      <ModalInstalarApp
        iosOpen={iosOpen}
        onIosOpenChange={setIosOpen}
        desktopOpen={desktopOpen}
        onDesktopOpenChange={setDesktopOpen}
      />
    </>
  )
}

export default InstallAppButton
