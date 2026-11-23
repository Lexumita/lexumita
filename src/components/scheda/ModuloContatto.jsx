// src/components/scheda/ModuloContatto.jsx
//
// «Scrivi»: il cliente manda un messaggio al professionista, che lo riceve per email e risponde
// direttamente. Nell'anteprima del professionista il modulo si vede ma non invia.

import { useEffect, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { X, Send, CheckCircle, AlertCircle } from 'lucide-react'
import { useTranslation, Trans } from 'react-i18next'
import { inviaContatto, nomeCompleto } from '@/lib/schedaProfessionista'

const VUOTO = { nome: '', email: '', telefono: '', messaggio: '', sito_web: '' }

export default function ModuloContatto({ scheda, aperto, onChiudi, anteprima = false }) {
    const { t } = useTranslation('trova_professionista')
    const [campi, setCampi] = useState(VUOTO)
    const [stato, setStato] = useState('pronto') // pronto | invio | inviato | errore
    const [errore, setErrore] = useState('')
    const primo = useRef(null)
    const chiudi = useRef(onChiudi)
    chiudi.current = onChiudi
    const nome = nomeCompleto(scheda)

    // Solo all'apertura: chi apre passa spesso una funzione nuova a ogni disegno
    useEffect(() => {
        if (!aperto) return
        setStato('pronto')
        setErrore('')
        const tasto = e => { if (e.key === 'Escape') chiudi.current() }
        document.addEventListener('keydown', tasto)
        const fuoco = setTimeout(() => primo.current?.focus(), 50)
        return () => { document.removeEventListener('keydown', tasto); clearTimeout(fuoco) }
    }, [aperto])

    if (!aperto) return null

    const cambia = (k) => (e) => setCampi(c => ({ ...c, [k]: e.target.value }))

    async function invia(e) {
        e.preventDefault()
        if (anteprima) return
        if (!campi.nome.trim() || !campi.email.trim() || !campi.messaggio.trim()) {
            setErrore(t('contatto.campi'))
            return
        }
        setStato('invio')
        setErrore('')
        try {
            const r = await inviaContatto({ slug: scheda.slug, ...campi })
            if (r?.ok === false) throw new Error(r.error ?? '')
            setStato('inviato')
            setCampi(VUOTO)
        } catch (err) {
            setStato('errore')
            setErrore(err?.message && err.message.length < 160 ? err.message : t('contatto.errore'))
        }
    }

    const input = 'w-full bg-petrolio border border-white/10 text-nebbia font-body text-sm px-4 py-2.5 outline-none focus:border-oro/50 placeholder:text-nebbia/25'

    return (
        <div className="fixed inset-0 !m-0 z-[60] flex items-end sm:items-center justify-center p-0 sm:p-4" role="dialog" aria-modal="true" aria-labelledby="titolo-contatto">
            <div className="absolute inset-0 bg-black/70" onClick={onChiudi} />
            <div className="relative w-full sm:max-w-lg max-h-[92vh] overflow-y-auto bg-slate border border-white/10 p-6 space-y-4">
                <div className="flex items-start justify-between gap-3">
                    <div>
                        <h2 id="titolo-contatto" className="font-display text-2xl text-nebbia">{t('contatto.titolo', { nome })}</h2>
                        <p className="font-body text-xs text-nebbia/45 mt-1">{t('contatto.intro')}</p>
                    </div>
                    <button type="button" onClick={onChiudi} aria-label={t('contatto.chiudi')} className="p-2 -m-2 text-nebbia/40 hover:text-nebbia">
                        <X size={18} />
                    </button>
                </div>

                {stato === 'inviato' ? (
                    <div className="p-4 bg-salvia/5 border border-salvia/25 space-y-1">
                        <p className="font-body text-sm text-salvia flex items-center gap-2"><CheckCircle size={15} /> {t('contatto.inviato_titolo')}</p>
                        <p className="font-body text-xs text-nebbia/55">{t('contatto.inviato_testo', { nome })}</p>
                    </div>
                ) : (
                    <form onSubmit={invia} className="space-y-3" noValidate>
                        {anteprima && <p className="font-body text-xs text-amber-400/80 bg-amber-900/10 border border-amber-500/25 px-3 py-2">{t('contatto.anteprima')}</p>}
                        <div>
                            <label className="block font-body text-xs text-nebbia/40 tracking-widest uppercase mb-1.5" htmlFor="ct-nome">{t('contatto.nome')}</label>
                            <input id="ct-nome" ref={primo} className={input} value={campi.nome} onChange={cambia('nome')} autoComplete="name" maxLength={120} />
                        </div>
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                            <div>
                                <label className="block font-body text-xs text-nebbia/40 tracking-widest uppercase mb-1.5" htmlFor="ct-email">{t('contatto.email')}</label>
                                <input id="ct-email" type="email" className={input} value={campi.email} onChange={cambia('email')} autoComplete="email" maxLength={160} />
                            </div>
                            <div>
                                <label className="block font-body text-xs text-nebbia/40 tracking-widest uppercase mb-1.5" htmlFor="ct-tel">{t('contatto.telefono')}</label>
                                <input id="ct-tel" type="tel" className={input} value={campi.telefono} onChange={cambia('telefono')} autoComplete="tel" maxLength={40} />
                            </div>
                        </div>
                        <div>
                            <label className="block font-body text-xs text-nebbia/40 tracking-widest uppercase mb-1.5" htmlFor="ct-msg">{t('contatto.messaggio')}</label>
                            <textarea id="ct-msg" rows={5} className={`${input} resize-y`} value={campi.messaggio} onChange={cambia('messaggio')}
                                placeholder={t('contatto.messaggio_placeholder')} maxLength={2000} />
                        </div>
                        {/* Trappola per i programmi automatici: nascosta a chi usa il sito */}
                        <div aria-hidden="true" className="absolute -left-[9999px] w-px h-px overflow-hidden">
                            <label htmlFor="ct-sito">Sito web</label>
                            <input id="ct-sito" tabIndex={-1} autoComplete="off" value={campi.sito_web} onChange={cambia('sito_web')} />
                        </div>
                        <p className="font-body text-[11px] text-nebbia/35 leading-relaxed">
                            <Trans t={t} i18nKey="contatto.privacy" components={{ link: <Link to="/privacy" className="text-oro/80 hover:text-oro underline" target="_blank" /> }} />
                        </p>
                        {errore && <p className="flex items-center gap-2 text-red-400 text-xs font-body p-3 bg-red-900/10 border border-red-500/20"><AlertCircle size={14} className="shrink-0" /> {errore}</p>}
                        <button type="submit" disabled={anteprima || stato === 'invio'} className="btn-primary w-full justify-center flex items-center gap-2 text-sm disabled:opacity-40">
                            <Send size={14} /> {stato === 'invio' ? t('contatto.inviando') : t('contatto.invia')}
                        </button>
                    </form>
                )}
            </div>
        </div>
    )
}
