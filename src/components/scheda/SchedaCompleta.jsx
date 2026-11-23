// src/components/scheda/SchedaCompleta.jsx
//
// La scheda intera di un professionista: la vede il cliente in /trova-professionista/:slug e il
// professionista nell'anteprima, identica (anteprima = il modulo «Scrivi» non invia).

import { useState } from 'react'
import { MapPin, Phone, Mail, Globe, Send, BadgeCheck, Video, Navigation, Languages } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import FotoProfessionista from './FotoProfessionista'
import MappaStudio from './MappaStudio'
import ModuloContatto from './ModuloContatto'
import {
    nomeCompleto, nomeAreaDi, rigaIndirizzo, linkIndicazioni, sitoConProtocollo, sitoSenzaProtocollo, PROFESSIONI,
} from '@/lib/schedaProfessionista'

export default function SchedaCompleta({ scheda: s, anteprima = false, fotoLocale = null }) {
    const { t } = useTranslation('trova_professionista')
    const [scrivi, setScrivi] = useState(false)
    const nome = nomeCompleto(s) || '—'
    const indirizzo = rigaIndirizzo(s)
    const haPosizione = s.lat != null && s.lng != null
    const esterno = anteprima ? {} : { target: '_blank', rel: 'noopener noreferrer' }

    return (
        <div className="space-y-6">
            {/* Intestazione */}
            <div className="flex flex-col sm:flex-row gap-5 sm:items-center">
                <FotoProfessionista scheda={s} fotoLocale={fotoLocale} className="w-24 h-24" testo="text-3xl" />
                <div className="min-w-0 flex-1 space-y-1.5">
                    <h1 className="font-display text-3xl md:text-4xl font-light text-nebbia leading-tight">{nome}</h1>
                    <p className="font-body text-sm text-nebbia/55">
                        {[PROFESSIONI[s.professione]?.nome, s.studio].filter(Boolean).join(' · ')}
                    </p>
                    <p className="font-body text-xs text-nebbia/40">
                        {[s.ordine, s.anno_iscrizione ? t('scheda.iscritto_dal', { anno: s.anno_iscrizione }) : null].filter(Boolean).join(' · ')}
                    </p>
                    <p className="inline-flex items-center gap-1.5 px-2.5 py-1 border border-salvia/30 bg-salvia/10 text-salvia font-body text-xs">
                        <BadgeCheck size={13} /> {t('scheda.verificato_esteso')}
                    </p>
                </div>
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-5 gap-5">
                {/* Chi è e di cosa si occupa */}
                <div className="lg:col-span-3 space-y-5">
                    {s.presentazione?.trim() && (
                        <section className="bg-slate border border-white/5 p-5">
                            <p className="section-label mb-3">{t('scheda.presentazione')}</p>
                            <p className="font-body text-sm text-nebbia/70 leading-relaxed whitespace-pre-line">{s.presentazione}</p>
                        </section>
                    )}
                    {(s.aree?.length > 0) && (
                        <section className="bg-slate border border-white/5 p-5">
                            <p className="section-label mb-3">{t('scheda.aree')}</p>
                            <div className="flex flex-wrap gap-2">
                                {s.aree.map(a => (
                                    <span key={a} className="font-body text-xs px-2.5 py-1 bg-petrolio/60 border border-oro/15 text-nebbia/75">{nomeAreaDi(s.professione, a)}</span>
                                ))}
                            </div>
                            {(s.lingue?.length > 0 || s.online) && (
                                <div className="flex flex-wrap gap-x-5 gap-y-2 mt-4 pt-4 border-t border-white/5">
                                    {s.lingue?.length > 0 && (
                                        <p className="font-body text-xs text-nebbia/55 flex items-center gap-1.5">
                                            <Languages size={13} className="text-oro/70" /> {t('scheda.lingue')}: {s.lingue.join(', ')}
                                        </p>
                                    )}
                                    {s.online && (
                                        <p className="font-body text-xs text-nebbia/55 flex items-center gap-1.5">
                                            <Video size={13} className="text-oro/70" /> {t('scheda.online')}
                                        </p>
                                    )}
                                </div>
                            )}
                        </section>
                    )}
                </div>

                {/* Dove e come contattarlo */}
                <div className="lg:col-span-2 space-y-5">
                    <section className="bg-slate border border-white/5 p-5 space-y-3">
                        <p className="section-label">{t('scheda.contatti')}</p>
                        <div className="space-y-2">
                            {s.telefono && (
                                <a href={anteprima ? undefined : `tel:${s.telefono.replace(/\s+/g, '')}`} className="flex items-center gap-2.5 font-body text-sm text-nebbia/80 hover:text-oro">
                                    <Phone size={14} className="text-oro/70 shrink-0" /> {s.telefono}
                                </a>
                            )}
                            {s.email && (
                                <a href={anteprima ? undefined : `mailto:${s.email}`} className="flex items-center gap-2.5 font-body text-sm text-nebbia/80 hover:text-oro break-all">
                                    <Mail size={14} className="text-oro/70 shrink-0" /> {s.email}
                                </a>
                            )}
                            {s.sito && (
                                <a href={anteprima ? undefined : sitoConProtocollo(s.sito)} {...esterno} className="flex items-center gap-2.5 font-body text-sm text-nebbia/80 hover:text-oro break-all">
                                    <Globe size={14} className="text-oro/70 shrink-0" /> {sitoSenzaProtocollo(s.sito)}
                                </a>
                            )}
                        </div>
                        <button type="button" onClick={() => setScrivi(true)} className="btn-primary w-full justify-center flex items-center gap-2 text-sm">
                            <Send size={14} /> {t('contatto.titolo', { nome })}
                        </button>
                    </section>

                    <section className="bg-slate border border-white/5 p-5 space-y-3">
                        <p className="section-label">{t('scheda.dove')}</p>
                        {indirizzo && (
                            <p className="font-body text-sm text-nebbia/75 flex items-start gap-2">
                                <MapPin size={14} className="text-oro/70 shrink-0 mt-0.5" /> {indirizzo}
                            </p>
                        )}
                        {haPosizione && (
                            <MappaStudio punti={[{ id: s.slug ?? 'scheda', lat: s.lat, lng: s.lng, titolo: s.studio || nome }]} className="h-56" etichetta={t('scheda.dove')} />
                        )}
                        {indirizzo && (
                            <a href={anteprima ? undefined : linkIndicazioni(s)} {...esterno} className="inline-flex items-center gap-1.5 font-body text-xs text-oro hover:text-oro/75">
                                <Navigation size={12} /> {t('scheda.indicazioni')}
                            </a>
                        )}
                    </section>
                </div>
            </div>

            <p className="font-body text-[11px] text-nebbia/30 leading-relaxed">{t('scheda.avviso')}</p>

            <ModuloContatto scheda={s} aperto={scrivi} onChiudi={() => setScrivi(false)} anteprima={anteprima} />
        </div>
    )
}
