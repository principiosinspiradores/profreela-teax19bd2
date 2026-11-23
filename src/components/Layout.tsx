import { Outlet, Link } from 'react-router-dom'
import { SidebarProvider, SidebarTrigger, SidebarInset } from '@/components/ui/sidebar'
import { useAuth } from '@/hooks/use-auth'
import { AppSidebar } from './AppSidebar'
import { NotificationBell } from './NotificationBell'
import { InstallAppButton } from './InstallAppButton'
import { BrandLogo } from './BrandLogo'

function PublicHeader() {
  return (
    <header className="sticky top-0 z-50 w-full border-b bg-background/95 backdrop-blur supports-[backdrop-filter]:bg-background/60 shadow-xs">
      <div className="container flex h-16 items-center justify-between">
        <Link to="/" className="flex items-center">
          <BrandLogo size="md" />
        </Link>
        <span className="text-xs text-muted-foreground font-medium hidden sm:inline-block bg-muted/60 px-2.5 py-1 rounded-full border border-border/50">
          profreela.com.br
        </span>
      </div>
    </header>
  )
}

function PublicFooter() {
  return (
    <footer className="border-t bg-muted/30">
      <div className="container py-8 flex flex-col sm:flex-row items-center justify-between gap-4 text-sm text-muted-foreground">
        <div className="flex items-center gap-2">
          <BrandLogo size="sm" />
          <span>© {new Date().getFullYear()} ProFreela. Todos os direitos reservados.</span>
        </div>
        <nav className="flex items-center gap-4">
          <Link to="/termos" className="hover:text-foreground underline">
            Termos de Uso
          </Link>
          <Link to="/privacidade" className="hover:text-foreground underline">
            Política de Privacidade
          </Link>
        </nav>
      </div>
    </footer>
  )
}

function AuthenticatedHeader() {
  return (
    <header className="sticky top-0 z-40 flex h-16 shrink-0 items-center gap-2 border-b bg-background px-4 shadow-sm">
      <SidebarTrigger className="-ml-1" label="Menu" />
      <div className="flex flex-1 items-center justify-end gap-2">
        <InstallAppButton />
        <NotificationBell />
      </div>
    </header>
  )
}

export default function Layout() {
  const { role } = useAuth()

  if (role === 'guest') {
    return (
      <div className="min-h-screen flex flex-col bg-background font-sans antialiased text-foreground">
        <PublicHeader />
        <main className="flex-1 flex flex-col">
          <Outlet />
        </main>
        <PublicFooter />
      </div>
    )
  }

  return (
    <SidebarProvider>
      <div className="flex min-h-screen w-full bg-muted/30">
        <AppSidebar />
        <SidebarInset className="flex flex-col w-full bg-background overflow-hidden">
          <AuthenticatedHeader />
          <main className="flex-1 flex flex-col h-full overflow-y-auto p-4 md:p-6 lg:p-8 animate-fade-in">
            <Outlet />
          </main>
        </SidebarInset>
      </div>
    </SidebarProvider>
  )
}
