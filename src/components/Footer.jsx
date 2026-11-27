import { Link } from 'react-router-dom'
import { Mail, Shield, Lock, ArrowRight } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import logo from '@/assets/logo.png'
import { NOVITA_ATTIVA } from '@/lib/novita'
import { SOCIAL, IconaInstagram, IconaTikTok } from '@/components/Social'
import BadgeApp from '@/components/BadgeApp'
import { useAuth } from '@/context/AuthContext'

// Gli inviti sotto «Sicurezza & Privacy» (27-11-2026): chi non ha l'accesso va all'iscrizione,
// chi ce l'ha arriva dritto alla chat di Lex o alla sua scheda pubblica
function invitoLex(role) {
  if (!role) return '/registrati'
  if (role === 'user') return '/area/chat'
  if (role === 'avvocato' || role === 'commercialista') return '/chat'
  return '/#lexai'
}
function invitoScheda(role) {
  if (!role) return '/registrati'
  if (role === 'user') return '/area/scheda-pubblica'
  if (role === 'avvocato' || role === 'commercialista') return '/scheda-pubblica'
  return '/trova-professionista'
}

export default function Footer() {
  const { t } = useTranslation('comp_footer')
  const { profile } = useAuth()

  return (
    <footer className="border-t border-white/5 bg-petrolio">
      <div className="max-w-6xl mx-auto px-6 py-16">
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-12">

          {/* Brand */}
          <div>
            <img src={logo} alt="Lexum" className="h-12 w-auto mb-4" />
            <p className="font-body text-sm text-nebbia/35 leading-relaxed max-w-xs">
              {t('brand.description')}
            </p>
            <div className="flex items-center gap-1.5 mt-5">
              <div className="w-1.5 h-1.5 rounded-full bg-salvia animate-pulse" />
              <span className="font-body text-xs text-nebbia/25">{t('brand.status')}</span>
            </div>
            {/* L'app sul telefono (30-10-2026) */}
            <BadgeApp altezza="h-12" allinea="items-start" className="mt-6" />
          </div>

          {/* Links */}
          <div>
            <p className="font-body text-xs text-nebbia/30 tracking-[0.25em] uppercase mb-5">{t('nav.title')}</p>
            <ul className="space-y-3">
              {[
                // Stesso ordine della barra in alto (27-11-2026): Studi Legali e Lex, strumenti, Costituzione e
                // Articoli (la tendina «Approfondimenti»), Trova un professionista, Contatti
                { to: '/', key: 'home' },
                { to: '/per-avvocati', key: 'lawyers' },
                { to: '/#lexai', key: 'lex_ai' },
                { to: '/strumenti', key: 'strumenti' },
                { to: '/costituzione', key: 'costituzione' },
                { to: '/novita', key: 'novita' },
                { to: '/trova-professionista', key: 'trova_professionista' },
                { to: '/contatti', key: 'contacts' },
              ].filter(l => NOVITA_ATTIVA || l.to !== '/novita').map(({ to, key }) => (
                <li key={to}>
                  <Link to={to} className="font-body text-sm text-nebbia/40 hover:text-oro transition-colors">
                    {t(`nav.${key}`)}
                  </Link>
                </li>
              ))}
            </ul>
          </div>

          {/* Trust */}
          <div>
            <p className="font-body text-xs text-nebbia/30 tracking-[0.25em] uppercase mb-5">{t('trust.title')}</p>
            <ul className="space-y-4">
              {[
                { icon: Shield, text: t('trust.encrypted') },
                { icon: Lock, text: t('trust.compliance') },
                { icon: Mail, text: t('trust.email') },
              ].map(({ icon: Icon, text }) => (
                <li key={text} className="flex items-center gap-3">
                  <div className="w-7 h-7 flex items-center justify-center border border-salvia/20 bg-salvia/5 shrink-0">
                    <Icon size={12} className="text-salvia" />
                  </div>
                  <span className="font-body text-sm text-nebbia/40">{text}</span>
                </li>
              ))}
            </ul>
            <div className="mt-8 flex flex-col items-start gap-3">
              {[
                { to: invitoLex(profile?.role), key: 'lex' },
                { to: invitoScheda(profile?.role), key: 'scheda' },
              ].map(({ to, key }) => (
                <Link key={key} to={to}
                  className="inline-flex items-center gap-2 px-4 py-2 border border-oro/30 text-oro font-body text-xs hover:bg-oro/10 hover:border-oro/50 transition-colors">
                  {t(`inviti.${key}`)} <ArrowRight size={12} />
                </Link>
              ))}
            </div>
          </div>

          {/* Social */}
          <div>
            <p className="font-body text-xs text-nebbia/30 tracking-[0.25em] uppercase mb-5">{t('social.title')}</p>
            <ul className="space-y-4">
              {[
                { href: SOCIAL.instagram, key: 'instagram', Icona: IconaInstagram },
                { href: SOCIAL.tiktok, key: 'tiktok', Icona: IconaTikTok },
              ].map(({ href, key, Icona }) => (
                <li key={key}>
                  <a href={href} target="_blank" rel="noopener noreferrer" aria-label={t(`social.${key}`)}
                    className="group flex items-center gap-3">
                    <span className="w-7 h-7 flex items-center justify-center shrink-0">
                      <Icona size={24} />
                    </span>
                    <span className="font-body text-sm text-nebbia/40 group-hover:text-oro transition-colors">
                      {t(`social.${key}_nome`)} <span className="text-nebbia/25">{t('social.profilo')}</span>
                    </span>
                  </a>
                </li>
              ))}
            </ul>
          </div>
        </div>

        {/* Bottom bar */}
        <div className="mt-16 pt-6 border-t border-white/5 flex flex-col sm:flex-row items-center justify-between gap-4">
          <div className="flex flex-col sm:flex-row items-center gap-3 sm:gap-6">
            <p className="font-body text-xs text-nebbia/20">
              {t('bottom.copyright', { year: new Date().getFullYear() })}
            </p>
            <span className="hidden sm:block text-nebbia/10">·</span>
            <p className="font-body text-xs text-nebbia/20">
              {t('bottom.company')}
            </p>
          </div>
          <div className="flex flex-wrap items-center justify-center sm:justify-end gap-x-6 gap-y-2">
            <Link to="/privacy" className="font-body text-xs text-nebbia/20 hover:text-nebbia/40 transition-colors">
              {t('bottom.privacy')}
            </Link>
            <Link to="/termini" className="font-body text-xs text-nebbia/20 hover:text-nebbia/40 transition-colors">
              {t('bottom.terms')}
            </Link>
            {/* La piattaforma gemella per la Svizzera: solo un collegamento, niente hreflang (prodotti diversi). */}
            <a href="https://www.lexum.ch" target="_blank" rel="noopener" className="font-body text-xs text-nebbia/20 hover:text-nebbia/40 transition-colors">
              {t('bottom.other_site')}
            </a>
          </div>
        </div>
      </div>
    </footer>
  )
}