// ModalInstalarApp.tsx — porta do Facilities B2B, com a paleta do ProFreela
// (#0D4F5C / #D4A017). Guia visual para iOS e para Android/desktop.
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from '@/components/ui/dialog'
import { Button } from '@/components/ui/button'
import { Smartphone, Share, PlusSquare, CheckCircle2 } from 'lucide-react'

interface ModalInstalarAppProps {
  iosOpen: boolean
  onIosOpenChange: (open: boolean) => void
  desktopOpen: boolean
  onDesktopOpenChange: (open: boolean) => void
}

export function ModalInstalarApp({
  iosOpen,
  onIosOpenChange,
  desktopOpen,
  onDesktopOpenChange,
}: ModalInstalarAppProps) {
  return (
    <>
      <Dialog open={iosOpen} onOpenChange={onIosOpenChange}>
        <DialogContent className="max-w-md p-6 rounded-2xl">
          <DialogHeader className="space-y-2">
            <div className="w-12 h-12 rounded-2xl bg-[#0D4F5C]/10 border border-[#0D4F5C]/20 flex items-center justify-center">
              <Smartphone className="w-6 h-6 text-[#0D4F5C]" />
            </div>
            <DialogTitle className="text-lg font-bold">Instalar o app no iPhone</DialogTitle>
            <DialogDescription className="text-xs text-muted-foreground">
              No iPhone/iPad as notificações push só funcionam com o app adicionado à Tela de
              Início. São 3 passos no Safari:
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-3 py-3">
            <div className="flex items-start gap-3 p-3 rounded-xl bg-muted/40 border">
              <div className="w-7 h-7 rounded-full bg-[#0D4F5C] text-white font-bold text-xs flex items-center justify-center shrink-0">
                1
              </div>
              <div className="space-y-1">
                <p className="text-xs font-semibold flex items-center gap-1.5">
                  Toque em Compartilhar
                  <span className="inline-flex p-1 rounded bg-muted">
                    <Share className="w-3.5 h-3.5 text-[#0D4F5C]" />
                  </span>
                </p>
                <p className="text-[11px] text-muted-foreground">
                  Na barra inferior do Safari: o ícone com o quadrado e a seta para cima.
                </p>
              </div>
            </div>

            <div className="flex items-start gap-3 p-3 rounded-xl bg-muted/40 border">
              <div className="w-7 h-7 rounded-full bg-[#0D4F5C] text-white font-bold text-xs flex items-center justify-center shrink-0">
                2
              </div>
              <div className="space-y-1">
                <p className="text-xs font-semibold flex items-center gap-1.5">
                  Toque em &quot;Adicionar à Tela de Início&quot;
                  <span className="inline-flex p-1 rounded bg-muted">
                    <PlusSquare className="w-3.5 h-3.5 text-[#0D4F5C]" />
                  </span>
                </p>
                <p className="text-[11px] text-muted-foreground">
                  Role a lista de opções para baixo até encontrá-la.
                </p>
              </div>
            </div>

            <div className="flex items-start gap-3 p-3 rounded-xl bg-muted/40 border">
              <div className="w-7 h-7 rounded-full bg-[#0D4F5C] text-white font-bold text-xs flex items-center justify-center shrink-0">
                3
              </div>
              <div className="space-y-1">
                <p className="text-xs font-semibold">
                  Toque em <span className="text-[#0D4F5C] font-bold">&quot;Adicionar&quot;</span>{' '}
                  no canto superior direito
                </p>
                <p className="text-[11px] text-muted-foreground">
                  O ícone do ProFreela aparece na sua tela inicial, com notificações push.
                </p>
              </div>
            </div>
          </div>

          <DialogFooter>
            <Button
              className="w-full bg-[#0D4F5C] hover:bg-[#0D4F5C]/90 text-white text-xs font-semibold"
              onClick={() => onIosOpenChange(false)}
            >
              Entendi, vou adicionar
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={desktopOpen} onOpenChange={onDesktopOpenChange}>
        <DialogContent className="max-w-md p-6 rounded-2xl">
          <DialogHeader className="space-y-2">
            <div className="w-12 h-12 rounded-2xl bg-[#0D4F5C]/10 border border-[#0D4F5C]/20 flex items-center justify-center">
              <Smartphone className="w-6 h-6 text-[#0D4F5C]" />
            </div>
            <DialogTitle className="text-lg font-bold">Instalar o app</DialogTitle>
            <DialogDescription className="text-xs text-muted-foreground">
              Instale o ProFreela direto no seu dispositivo:
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-3 py-2 text-xs">
            <div className="p-3 rounded-xl bg-muted/40 border space-y-1">
              <p className="font-semibold flex items-center gap-1.5">
                <CheckCircle2 className="w-3.5 h-3.5 text-[#D4A017]" /> Android (Chrome)
              </p>
              <p className="text-[11px] text-muted-foreground">
                Se a janela de instalação não abrir de imediato, toque nos 3 pontinhos do Chrome e
                escolha &quot;Instalar aplicativo&quot;.
              </p>
            </div>
            <div className="p-3 rounded-xl bg-muted/40 border space-y-1">
              <p className="font-semibold flex items-center gap-1.5">
                <CheckCircle2 className="w-3.5 h-3.5 text-[#D4A017]" /> Computador (Chrome / Edge)
              </p>
              <p className="text-[11px] text-muted-foreground">
                Clique no ícone de instalação na barra de endereços para fixar o app.
              </p>
            </div>
          </div>

          <DialogFooter>
            <Button
              className="w-full bg-[#0D4F5C] hover:bg-[#0D4F5C]/90 text-white text-xs font-semibold"
              onClick={() => onDesktopOpenChange(false)}
            >
              Fechar
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  )
}
