// src/components/scheda/SchedaCard.jsx — il professionista nell'elenco di «Trova il tuo professionista».
import { Link } from 'react-router-dom'
import { MapPin, Phone, Send, BadgeCheck, Video, ArrowRight } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import FotoProfessionista from './FotoProfessionista'
import { nomeCompleto, nomeAreaDi, PROFESSIONI } from '@/lib/schedaProfessionista'

export default function SchedaCard({ scheda: s, selezionata = false, onSeleziona, onScrivi, anteprima = false, fotoLocale = null }) {
    const { t } = useTranslation('trova_professionista')
    const aree = s.aree ?? []
    const visibili = aree.slice(0, 3)
    const luogo = [s.comune, s.provincia ? `(${s.provincia})` : ''].filter(Boolean).join(' ')
    const link = s.slug ? `/trova-professionista/${s.slug}` : null

    return (
        <article
            onMouseEnter={() => onSeleziona?.(s.slug)}
            onFocus={() => onSeleziona?.(s.slug)}
            className={`bg-slate border p-5 transition-all duration-200 ${selezionata
                ? 'border-oro/80 ring-1 ring-oro/35 shadow-[0_0_22px_rgba(201,164,92,0.16)]'
                : 'border-white/5 hover:border-oro/25'}`}
        >
            <div className="flex gap-4">
                <FotoProfessionista scheda={s} fotoLocale={fotoLocale} className="w-16 h-16" />
                <div className="min-w-0 flex-1">
                    <div className="flex items-start justify-between gap-2">
                        <h3 className="font-display text-xl text-nebbia leading-tight">
                            {link && !anteprima
                                ? <Link to={link} className="hover:text-oro transition-colors">{nomeCompleto(s) || '—'}</Link>
                                : (nomeCompleto(s) || '—')}
                        </h3>
                        <span title={t('scheda.verificato_esteso')} className="inline-flex items-center gap-1 px-2 py-0.5 border border-salvia/30 bg-salvia/10 text-salvia font-body text-[10px] uppercase tracking-widest shrink-0">
                            <BadgeCheck size={11} /> {t('scheda.verificato')}
                        </span>
                    </div>
                    <p className="font-body text-xs text-nebbia/45 mt-0.5 truncate">
                        {[PROFESSIONI[s.professione]?.nome, s.studio].filter(Boolean).join(' · ')}
                    </p>
                    {luogo && (
                        <p className="font-body text-xs text-nebbia/60 mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1">
                            <span className="inline-flex items-center gap-1.5 whitespace-nowrap"><MapPin size={12} className="text-oro/70 shrink-0" /> {luogo}</span>
                            {s.online && <span className="inline-flex items-center gap-1 text-nebbia/40 whitespace-nowrap"><Video size={11} /> {t('scheda.online')}</span>}
                        </p>
                    )}
                </div>
            </div>

            {aree.length > 0 && (
                <div className="flex flex-wrap gap-1.5 mt-4">
                    {visibili.map(a => (
                        <span key={a} className="font-body text-[11px] px-2 py-0.5 bg-petrolio/60 border border-white/8 text-nebbia/60">{nomeAreaDi(s.professione, a)}</span>
                    ))}
                    {aree.length > visibili.length && (
                        <span className="font-body text-[11px] px-2 py-0.5 text-nebbia/35">{t('scheda.altre_aree', { count: aree.length - visibili.length })}</span>
                    )}
                </div>
            )}

            <div className="flex flex-wrap items-center gap-2 mt-4 pt-4 border-t border-white/5">
                {link && !anteprima ? (
                    <Link to={link} className="inline-flex items-center gap-1.5 font-body text-xs text-oro hover:text-oro/75 mr-auto">
                        {t('scheda.vedi_scheda')} <ArrowRight size={12} />
                    </Link>
                ) : (
                    <span className="inline-flex items-center gap-1.5 font-body text-xs text-oro/60 mr-auto">{t('scheda.vedi_scheda')} <ArrowRight size={12} /></span>
                )}
                {s.telefono && (
                    <a href={anteprima ? undefined : `tel:${s.telefono.replace(/\s+/g, '')}`}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 border border-white/10 font-body text-xs text-nebbia/70 hover:border-oro/30 hover:text-nebbia">
                        <Phone size={12} /> {t('scheda.chiama')}
                    </a>
                )}
                <button type="button" onClick={() => onScrivi?.(s)}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 border border-oro/30 bg-oro/5 font-body text-xs text-oro hover:bg-oro/10">
                    <Send size={12} /> {t('scheda.scrivi')}
                </button>
            </div>
        </article>
    )
}
