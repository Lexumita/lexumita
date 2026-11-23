import { useState } from 'react'
import { NavLink, Link, useNavigate, useLocation } from 'react-router-dom'
import { useAuth } from '@/context/AuthContext'
import { profiloCompleto } from '@/lib/profiloCompleto'
import { puoAttivareProva } from '@/lib/provaGratuita'
import logo from '@/assets/logo.png'
import {
  LogOut, Menu, X, Sparkles, Plus,
  Library, Search, ShieldCheck, CreditCard, Headphones, User, ChevronRight,
  Clock, CheckCircle, XCircle, Archive, Wrench, BadgeCheck
} from 'lucide-react'
import CampanellaNotifiche from '@/components/shared/CampanellaNotifiche'
import RisposteRecuperate from '@/components/shared/RisposteRecuperate'
import PallinoTicket from '@/components/shared/PallinoTicket'
import { useTicketDaRispondere } from '@/hooks/useTicketDaRispondere'
import { useCreditiDisponibili } from '@/hooks/useCreditiDisponibili'
import { VoceNuovaChat, EtichetteMenu } from '@/components/layouts/MenuChatEtichette'

export default function UserLayout({ children }) {
  // Pallino su «Domande?»: conversazioni aperte in cui l'ultimo messaggio è dell'altra persona.
  const daRispondere = useTicketDaRispondere()
  const { profile, signOut } = useAuth()
  const navigate = useNavigate()
  const [open, setOpen] = useState(false)
  const crediti = useCreditiDisponibili(profile?.id)
  const [bannerDismissed, setBannerDismissed] = useState(false)
  const { pathname } = useLocation()
  const paginaAcquista = pathname.includes('/area/acquista')
  const paginaVerifica = pathname.startsWith('/verifica')
  // Negli strumenti la colonna di destra segue lo scorrimento: con overflow-auto sul main non potrebbe
  const paginaStrumenti = pathname.startsWith('/area/strumenti')
  // Anche sulla scheda pubblica l'anteprima segue lo scorrimento (23-11-2026)
  const paginaScheda = pathname.startsWith('/area/scheda-pubblica')
  // La scheda in «Trova il tuo professionista» anche senza piano: basta aver indicato la professione
  const professionista = ['avvocato', 'commercialista'].includes(profile?.tipo_richiesta)

  // Stato verifica
  const status = profile?.verification_status
  const isPending = status === 'pending'
  const isApproved = status === 'approved'
  const isRejected = status === 'rejected'
  const isUnverified = !status || status === 'none'

  // Voce sidebar verifica (nascosta se rejected)
  // A sbloccare i piani è il PROFILO COMPLETO, non la verifica dei documenti: la voce resta finché mancano
  // dati, poi diventa il distintivo. 05-11-2026: resta anche per attivare la prova, e dopo un rifiuto dei documenti.
  const completo = profiloCompleto(profile)
  const provaDisponibile = !isRejected && puoAttivareProva(profile)
  const verifyItem = isRejected || provaDisponibile || !completo
    ? { path: '/verifica', label: 'Completa il profilo', icon: ShieldCheck, badge: isRejected ? 'Da rifare' : 'Da fare', badgeColor: 'amber' }
    : isPending
      ? { path: '/verifica/stato', label: 'Profilo', icon: ShieldCheck, badge: 'In verifica', badgeColor: 'amber' }
      : isApproved
        ? { path: '/verifica/stato', label: 'Profilo', icon: ShieldCheck, badge: 'Verificato', badgeColor: 'salvia' }
        : { path: '/verifica', label: 'Profilo', icon: ShieldCheck }

  const NAV = [
    { path: '/area', label: 'Banca Dati', icon: Library, end: true },
    { path: '/area/ricerche', label: 'Ricerche', icon: Search },
    { path: '/area/archivio', label: 'Archivio', icon: Archive },
    { path: '/area/strumenti', label: 'Strumenti', icon: Wrench },
    { path: '/area/assistenza', label: 'Domande?', icon: Headphones },
    { path: '/area/acquista', label: 'Acquista', icon: CreditCard },
    ...(professionista ? [{ path: '/area/scheda-pubblica', label: 'Scheda pubblica', icon: BadgeCheck }] : []),
    ...(verifyItem ? [verifyItem] : []),
    { path: '/area/profilo', label: 'Profilo', icon: User },
  ]

  // Banner contestuale: non sulla pagina Acquista, dove un privato sceglie già il suo abbonamento (28-10-2026)
  // 05-11-2026: il rifiuto dei documenti viene prima di tutto, con il motivo. Su «Completa il profilo» c'è già.
  const banner = bannerDismissed || paginaAcquista || paginaVerifica ? null
    : isRejected ? {
      icon: XCircle, color: 'red',
      text: `${profile?.prova_fermata_il ? 'La prova dello studio è stata fermata: i documenti non sono stati approvati.' : 'I documenti non sono stati approvati.'}${profile?.verification_note ? ` Motivo: ${profile.verification_note}` : ''}`,
      link: { to: '/verifica', label: 'Ricarica i documenti →' },
    }
      : provaDisponibile ? {
        icon: Clock, color: 'amber',
        text: 'Prova lo studio gratis per 3 giorni: servono documento d\'identità, iscrizione all\'Albo e dati di fatturazione.',
        link: { to: '/verifica', label: 'Completa ora →' },
      }
        : !completo ? {
          icon: Clock, color: 'amber',
          text: 'Completa il profilo e scegli un abbonamento: pratiche, clienti, atti e fatture si attivano subito. Bastano due minuti.',
          link: { to: '/verifica', label: 'Completa ora →' },
        }
          : !profile?.piano_id ? {
            icon: CheckCircle, color: 'salvia',
            text: 'Profilo completo: i piani sono sbloccati. Scegli quello adatto al tuo studio.',
            link: { to: '/area/acquista', label: 'Vedi piani →' },
          }
            : null

  const bannerColors = {
    amber: { bg: 'bg-amber-500/8', border: 'border-amber-500/20', text: 'text-amber-400/90', icon: 'text-amber-400' },
    salvia: { bg: 'bg-salvia/8', border: 'border-salvia/25', text: 'text-salvia', icon: 'text-salvia' },
    red: { bg: 'bg-red-500/8', border: 'border-red-500/20', text: 'text-red-400/90', icon: 'text-red-400' },
  }

  async function handleSignOut() {
    await signOut()
    navigate('/login')
  }

  return (
    <div className="flex min-h-screen bg-petrolio">
      {/* Overlay mobile */}
      {open && (
        <div className="fixed inset-0 bg-black/60 z-40 lg:hidden" onClick={() => setOpen(false)} />
      )}

      {/* Sidebar */}
      <aside className={`
        fixed top-0 left-0 h-full z-50 flex flex-col pt-safe-0
        w-52 bg-slate border-r border-white/5
        transition-transform duration-300
        ${open ? 'translate-x-0' : '-translate-x-full'}
        lg:translate-x-0 lg:sticky lg:top-0 lg:h-screen lg:z-auto
      `}>
        {/* Logo cliccabile → la chat, la pagina d'arrivo come nell'app (29-10-2026) */}
        <Link to="/area/chat" onClick={() => setOpen(false)} className="flex items-center justify-center px-5 py-6 border-b border-white/5 group">
          <img src={logo} alt="Lexum" className="h-16 w-auto transition-transform group-hover:scale-105" />
        </Link>

        {/* Nav */}
        <nav className="flex-1 overflow-y-auto py-4 space-y-0.5 px-2">
          <VoceNuovaChat to="/area/chat" onClick={() => setOpen(false)} />
          {NAV.map(({ path, label, icon: Icon, badge, badgeColor, end }) => (
            <NavLink key={path} to={path}
              onClick={() => setOpen(false)}
              end={end}
              className={({ isActive }) =>
                `flex items-center gap-3 px-3 py-2.5 font-body text-sm transition-colors group ${isActive
                  ? 'bg-oro/10 text-oro border-r-2 border-oro'
                  : 'text-nebbia/50 hover:text-nebbia hover:bg-white/5'
                }`
              }>
              <Icon size={16} strokeWidth={1.5} className="shrink-0" />
              <span className="flex-1">{label}</span>
              {path === '/area/assistenza' && <PallinoTicket n={daRispondere} />}
              {badge && (
                <span className={`font-body text-[10px] px-1.5 py-0.5 border whitespace-nowrap shrink-0 ${badgeColor === 'salvia' ? 'border-salvia/30 text-salvia' : 'border-amber-500/30 text-amber-400'
                  }`}>
                  {badge}
                </span>
              )}
              <ChevronRight size={13} className="opacity-0 group-hover:opacity-30 transition-opacity" />
            </NavLink>
          ))}
          <EtichetteMenu userId={profile?.id} base="/area/etichette" onApri={() => setOpen(false)} />
        </nav>

        {/* Footer sidebar: avatar + esci */}
        <div className="border-t border-white/5 p-4">
          <div className="flex items-center gap-3 mb-3">
            <div className="w-8 h-8 bg-salvia/20 border border-salvia/30 flex items-center justify-center">
              <span className="font-display text-sm font-semibold text-salvia">
                {profile?.nome?.[0] ?? profile?.email?.[0]?.toUpperCase() ?? 'U'}
              </span>
            </div>
            <div className="min-w-0">
              <p className="font-body text-xs font-medium text-nebbia truncate">
                {profile?.nome ? `${profile.nome} ${profile.cognome ?? ''}`.trim() : profile?.email}
              </p>
              <p className="font-body text-[10px] text-nebbia/30 mt-0.5">
                {isApproved ? 'Verificato' : isPending ? 'In verifica' : isRejected ? 'Non verificato' : 'Account base'}
              </p>
            </div>
          </div>
          <button onClick={handleSignOut}
            className="w-full flex items-center gap-2 font-body text-xs text-nebbia/40 hover:text-red-400 transition-colors px-1 py-1">
            <LogOut size={13} /> Esci
          </button>
        </div>
      </aside>

      {/* Main column */}
      <div className="flex-1 flex flex-col min-w-0">

        {/* Header desktop */}
        <header className="hidden lg:flex items-center justify-between px-6 py-3 border-b border-white/5 bg-slate">
          <div /> {/* spacer */}
          <div className="flex items-center gap-4">
            {/* Campanella notifiche */}
            <CampanellaNotifiche />

            <Link to="/area/acquista"
              title="Acquista crediti AI"
              className="flex items-center gap-1.5 px-3 py-1.5 bg-petrolio border border-salvia/20 hover:border-salvia/40 transition-colors group">
              <Sparkles size={13} className="text-salvia" />
              <span className="font-body text-sm text-nebbia/80 group-hover:text-nebbia transition-colors">{crediti}</span>
              <Plus size={10} className="text-nebbia/30 group-hover:text-salvia transition-colors" />
            </Link>
            <span className="font-body text-sm text-nebbia/60">
              {profile?.nome ? `${profile.nome} ${profile.cognome ?? ''}`.trim() : profile?.email}
            </span>
          </div>
        </header>

        {/* Header mobile */}
        <div className="lg:hidden flex items-center gap-3 px-4 py-3 pt-safe border-b border-white/5 bg-slate">
          <button onClick={() => setOpen(true)} className="relative text-nebbia/50 hover:text-nebbia p-2 -m-2" aria-label="Apri il menu">
            <Menu size={20} />
            <PallinoTicket n={daRispondere} className="absolute top-1 right-1" />
          </button>
          <img src={logo} alt="Lexum" className="h-10 w-auto" />
          <div className="ml-auto flex items-center gap-1.5 shrink-0">
            <Link to="/area/acquista"
              className="flex items-center gap-1.5 px-2.5 py-1 bg-petrolio border border-salvia/20">
              <Sparkles size={12} className="text-salvia" />
              <span className="font-body text-xs text-nebbia/80">{crediti}</span>
              <Plus size={9} className="text-nebbia/40" />
            </Link>
            {/* Campanella notifiche mobile: in fondo a destra, così il pannello sta nello schermo */}
            <CampanellaNotifiche />
          </div>
        </div>

        {/* Banner contestuale */}
        {banner && (
          <div className={`px-6 py-3 border-b ${bannerColors[banner.color].border} ${bannerColors[banner.color].bg} flex items-center gap-3`}>
            <banner.icon size={15} className={`shrink-0 ${bannerColors[banner.color].icon}`} />
            <p className={`flex-1 font-body text-xs ${bannerColors[banner.color].text} leading-relaxed`}>
              {banner.text}
            </p>
            {banner.link && (
              <Link to={banner.link.to}
                className={`font-body text-xs font-medium ${bannerColors[banner.color].text} hover:underline shrink-0`}>
                {banner.link.label}
              </Link>
            )}
            <button onClick={() => setBannerDismissed(true)}
              className={`shrink-0 ${bannerColors[banner.color].text} opacity-50 hover:opacity-100 transition-opacity`}>
              <X size={14} />
            </button>
          </div>
        )}

        {/* Contenuto pagina */}
        <main className={`flex-1 p-4 lg:p-6 ${paginaStrumenti || paginaScheda ? 'overflow-x-clip' : 'overflow-auto'}`}>{children}</main>
      </div>

      {/* Popup «Mentre eri via, Lex ha finito» (risposte recuperate) */}
      <RisposteRecuperate area="privato" />
    </div>
  )
}