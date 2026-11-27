// src/pages/TrovaProfessionista.jsx
//
// «Trova il tuo professionista» (23-11-2026), la pagina pubblica: avvocati e commercialisti verificati,
// con l'abbonamento della scheda e «Visibile a tutti» acceso. L'elenco arriva dal database già filtrato
// (trova_professionisti) e in un ordine che cambia ogni giorno; la ricerca si fa qui, senza attese.

import { useEffect, useMemo, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { Helmet } from 'react-helmet-async'
import { useTranslation, Trans } from 'react-i18next'
import { Search, MapPin, List, Map as IconaMappa, X, Loader2, ArrowRight, SearchX } from 'lucide-react'
import SchedaCard from '@/components/scheda/SchedaCard'
import MappaStudio from '@/components/scheda/MappaStudio'
import ModuloContatto from '@/components/scheda/ModuloContatto'
import { useAuth } from '@/context/AuthContext'
import { AREE, elencoPubblico, filtraElenco, nomeCompleto } from '@/lib/schedaProfessionista'

const INPUT = 'w-full bg-petrolio border border-white/10 text-nebbia font-body text-sm px-4 py-2.5 outline-none focus:border-oro/50 placeholder:text-nebbia/25'

export default function TrovaProfessionista() {
    const { t } = useTranslation('trova_professionista')
    const { profile } = useAuth()
    const [parametri, setParametri] = useSearchParams()
    const professione = parametri.get('professione') === 'commercialista' ? 'commercialista' : 'avvocato'
    const area = parametri.get('area') ?? ''
    const [luogo, setLuogo] = useState(parametri.get('luogo') ?? '')
    const [testo, setTesto] = useState(parametri.get('nome') ?? '')

    const [elenco, setElenco] = useState(null)
    const [errore, setErrore] = useState(false)
    const [selezionato, setSelezionato] = useState(null)
    const [scrivi, setScrivi] = useState(null)
    const [vista, setVista] = useState('elenco')

    useEffect(() => {
        elencoPubblico().then(setElenco).catch(() => { setErrore(true); setElenco([]) })
    }, [])

    // Luogo e nome entrano nell'indirizzo dopo un attimo: la ricerca si può condividere
    useEffect(() => {
        const attesa = setTimeout(() => {
            const p = new URLSearchParams(parametri)
            luogo.trim() ? p.set('luogo', luogo.trim()) : p.delete('luogo')
            testo.trim() ? p.set('nome', testo.trim()) : p.delete('nome')
            if (p.toString() !== parametri.toString()) setParametri(p, { replace: true })
        }, 350)
        return () => clearTimeout(attesa)
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [luogo, testo])

    function imposta(chiave, valore) {
        const p = new URLSearchParams(parametri)
        valore ? p.set(chiave, valore) : p.delete(chiave)
        if (chiave === 'professione') p.delete('area')
        setParametri(p, { replace: true })
    }

    function cancellaFiltri() {
        setLuogo('')
        setTesto('')
        const p = new URLSearchParams()
        if (professione === 'commercialista') p.set('professione', 'commercialista')
        setParametri(p, { replace: true })
    }

    const risultati = useMemo(() => filtraElenco(elenco, { professione, luogo, area, testo }), [elenco, professione, luogo, area, testo])
    const conteggi = useMemo(() => ({
        avvocato: (elenco ?? []).filter(s => s.professione === 'avvocato').length,
        commercialista: (elenco ?? []).filter(s => s.professione === 'commercialista').length,
    }), [elenco])
    const punti = risultati.map(s => ({ id: s.slug, lat: s.lat, lng: s.lng, titolo: nomeCompleto(s) }))
    const filtri = !!(luogo.trim() || testo.trim() || area)

    function seleziona(slug) {
        setSelezionato(slug)
        // al centro dello schermo: in fondo, a metà fuori, non si vedeva quale fosse
        document.getElementById(`scheda-${slug}`)?.scrollIntoView({ block: 'center', behavior: 'smooth' })
    }

    const linkInvito = profile?.role === 'user' ? '/area/scheda-pubblica'
        : ['avvocato', 'commercialista'].includes(profile?.role) ? '/scheda-pubblica' : '/registrati'

    return (
        <div className="min-h-screen bg-petrolio text-nebbia pt-20">
            <Helmet>
                <title>{t('meta.title')}</title>
                <meta name="description" content={t('meta.description')} />
                <link rel="canonical" href="https://www.lexum.it/trova-professionista" />
                <meta property="og:title" content={t('meta.title')} />
                <meta property="og:description" content={t('meta.description')} />
                <meta property="og:url" content="https://www.lexum.it/trova-professionista" />
            </Helmet>

            {/* Intestazione e ricerca */}
            <section className="px-6 pt-12 md:pt-16 pb-8 border-b border-white/5 relative">
                <div className="absolute inset-0 pointer-events-none overflow-hidden">
                    <div className="absolute -top-20 right-10 w-[420px] h-[420px] bg-oro/[0.04] rounded-full blur-3xl" />
                </div>
                <div className="max-w-6xl mx-auto relative">
                    <p className="font-body text-xs text-oro/60 tracking-[0.3em] uppercase mb-3">{t('hero.label')}</p>
                    <h1 className="font-display text-4xl md:text-6xl font-light text-nebbia leading-[1.1]">
                        <Trans t={t} i18nKey="hero.title" components={{ hl: <span className="text-oro" /> }} />
                    </h1>
                    <p className="font-body text-sm md:text-base text-nebbia/45 leading-relaxed max-w-2xl mt-4">{t('hero.subtitle')}</p>

                    <div className="mt-8 bg-slate border border-white/5 p-4 sm:p-5 space-y-4">
                        <div className="flex flex-wrap gap-2" role="tablist">
                            {['avvocato', 'commercialista'].map(p => (
                                <button key={p} type="button" role="tab" aria-selected={professione === p} onClick={() => imposta('professione', p === 'avvocato' ? '' : p)}
                                    className={`px-4 py-2 font-body text-sm border transition-colors ${professione === p ? 'bg-oro text-petrolio border-oro' : 'border-white/10 text-nebbia/60 hover:border-oro/30 hover:text-nebbia'}`}>
                                    {t(`ricerca.${p}`)}{elenco ? <span className={`ml-2 text-xs ${professione === p ? 'text-petrolio/60' : 'text-nebbia/30'}`}>{conteggi[p]}</span> : null}
                                </button>
                            ))}
                        </div>
                        <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                            <div>
                                <label htmlFor="tp-luogo" className="block font-body text-xs text-nebbia/40 tracking-widest uppercase mb-1.5">{t('ricerca.luogo')}</label>
                                <div className="relative">
                                    <MapPin size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-oro/60" />
                                    <input id="tp-luogo" className={`${INPUT} pl-9`} value={luogo} onChange={e => setLuogo(e.target.value)} placeholder={t('ricerca.luogo_placeholder')} autoComplete="address-level2" />
                                </div>
                            </div>
                            <div>
                                <label htmlFor="tp-area" className="block font-body text-xs text-nebbia/40 tracking-widest uppercase mb-1.5">{t('ricerca.area')}</label>
                                <select id="tp-area" className={INPUT} value={area} onChange={e => imposta('area', e.target.value)}>
                                    <option value="">{t('ricerca.area_tutte')}</option>
                                    {(AREE[professione] ?? []).map(([codice, nome]) => <option key={codice} value={codice}>{nome}</option>)}
                                </select>
                            </div>
                            <div>
                                <label htmlFor="tp-nome" className="block font-body text-xs text-nebbia/40 tracking-widest uppercase mb-1.5">{t('ricerca.testo')}</label>
                                <div className="relative">
                                    <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-nebbia/30" />
                                    <input id="tp-nome" className={`${INPUT} pl-9`} value={testo} onChange={e => setTesto(e.target.value)} placeholder={t('ricerca.testo_placeholder')} />
                                </div>
                            </div>
                        </div>
                    </div>
                </div>
            </section>

            {/* Risultati */}
            <section className="px-6 py-8">
                <div className="max-w-6xl mx-auto space-y-5">
                    <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
                        <p className="font-body text-sm text-nebbia/70">{elenco ? t('risultati.conteggio', { count: risultati.length }) : ''}</p>
                        {filtri && (
                            <button type="button" onClick={cancellaFiltri} className="inline-flex items-center gap-1 font-body text-xs text-nebbia/45 hover:text-oro">
                                <X size={12} /> {t('ricerca.cancella')}
                            </button>
                        )}
                        <p className="font-body text-[11px] text-nebbia/30 lg:ml-auto">{t('risultati.ordine')}</p>
                        <div className="lg:hidden w-full grid grid-cols-2 border border-white/10">
                            {[['elenco', List], ['mappa', IconaMappa]].map(([k, I]) => (
                                <button key={k} type="button" onClick={() => setVista(k)}
                                    className={`flex items-center justify-center gap-1.5 py-2.5 font-body text-xs ${vista === k ? 'bg-oro/10 text-oro' : 'text-nebbia/50'}`}>
                                    <I size={13} /> {t(`ricerca.${k}`)}
                                </button>
                            ))}
                        </div>
                    </div>

                    <div className="grid grid-cols-1 lg:grid-cols-[minmax(0,1fr)_440px] gap-6 items-start">
                        <div className={`space-y-4 ${vista === 'mappa' ? 'hidden lg:block' : ''}`}>
                            {elenco === null ? (
                                <p className="flex items-center gap-2 font-body text-sm text-nebbia/40 py-10"><Loader2 size={16} className="animate-spin" /> {t('risultati.caricamento')}</p>
                            ) : errore ? (
                                <p className="font-body text-sm text-red-400 py-10">{t('risultati.errore')}</p>
                            ) : risultati.length === 0 ? (
                                <div className="bg-slate border border-white/5 p-8 text-center space-y-2">
                                    <SearchX size={28} className="mx-auto text-nebbia/20" />
                                    <p className="font-display text-xl text-nebbia/80">{t('risultati.vuoto_titolo')}</p>
                                    <p className="font-body text-sm text-nebbia/40">{t('risultati.vuoto_testo')}</p>
                                </div>
                            ) : risultati.map(s => (
                                <div key={s.slug} id={`scheda-${s.slug}`} className="scroll-mt-24">
                                    <SchedaCard scheda={s} selezionata={selezionato === s.slug} onSeleziona={setSelezionato} onScrivi={setScrivi} />
                                </div>
                            ))}
                        </div>
                        <div className={`lg:sticky lg:top-24 ${vista === 'elenco' ? 'hidden lg:block' : ''}`}>
                            <MappaStudio punti={punti} selezionato={selezionato} onSeleziona={seleziona}
                                className="h-[65vh] lg:h-[calc(100vh-8rem)]" etichetta={t('ricerca.mappa')} />
                        </div>
                    </div>

                    {/* Per i professionisti */}
                    <div className="bg-slate border border-oro/15 p-6 flex flex-col sm:flex-row sm:items-center gap-4 mt-10">
                        <div className="flex-1">
                            <p className="font-display text-2xl text-nebbia">{t('invito.titolo')}</p>
                            <p className="font-body text-sm text-nebbia/45 mt-1">{t('invito.testo')}</p>
                        </div>
                        <Link to={linkInvito} className="btn-primary inline-flex items-center gap-2 text-sm self-start sm:self-auto">
                            {t('invito.cta')} <ArrowRight size={14} />
                        </Link>
                    </div>
                </div>
            </section>

            <ModuloContatto scheda={scrivi ?? {}} aperto={!!scrivi} onChiudi={() => setScrivi(null)} />
        </div>
    )
}
