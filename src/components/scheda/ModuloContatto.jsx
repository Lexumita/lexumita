// src/components/scheda/ModuloContatto.jsx
//
// «Scrivi»: il cliente manda una richiesta di contatto al professionista, senza registrarsi (27-11-2026).
// Due passi: 1) nome, cognome, email, telefono col prefisso e messaggio, tutti obbligatori;
// 2) il codice di 6 cifre arrivato all'email. La richiesta parte solo dopo la conferma: niente email
// inventate. Nell'anteprima del professionista il modulo si vede ma non invia.

import { useEffect, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { X, Send, CheckCircle, AlertCircle, ArrowLeft, Mail } from 'lucide-react'
import { useTranslation, Trans } from 'react-i18next'
import { chiediCodiceContatto, confermaContatto, rimandaCodiceContatto, emailValida, nomeCompleto } from '@/lib/schedaProfessionista'
import { PREFISSI, componiTelefono, erroreTelefono, staccaPrefisso } from '@/lib/telefono'

const VUOTO = { nome: '', cognome: '', email: '', prefisso: '+39', numero: '', messaggio: '', sito_web: '' }
const ATTESA_RIMANDA = 60

export default function ModuloContatto({ scheda, aperto, onChiudi, anteprima = false }) {
    const { t } = useTranslation('trova_professionista')
    const [campi, setCampi] = useState(VUOTO)
    const [passo, setPasso] = useState('dati') // dati | codice | inviato
    const [occupato, setOccupato] = useState(false)
    const [errore, setErrore] = useState('')
    const [richiestaId, setRichiestaId] = useState(null)
    const [codice, setCodice] = useState('')
    const [attesa, setAttesa] = useState(0)
    const [avviso, setAvviso] = useState('')
    const primo = useRef(null)
    const campoCodice = useRef(null)
    const chiudi = useRef(onChiudi)
    chiudi.current = onChiudi
    const nome = nomeCompleto(scheda)

    // Solo all'apertura: chi apre passa spesso una funzione nuova a ogni disegno
    useEffect(() => {
        if (!aperto) return
        setPasso('dati')
        setErrore('')
        setAvviso('')
        setCodice('')
        const tasto = e => { if (e.key === 'Escape') chiudi.current() }
        document.addEventListener('keydown', tasto)
        const fuoco = setTimeout(() => primo.current?.focus(), 50)
        return () => { document.removeEventListener('keydown', tasto); clearTimeout(fuoco) }
    }, [aperto])

    // Il conto alla rovescia per chiedere un codice nuovo
    useEffect(() => {
        if (attesa <= 0) return
        const t1 = setTimeout(() => setAttesa(a => a - 1), 1000)
        return () => clearTimeout(t1)
    }, [attesa])

    useEffect(() => { if (passo === 'codice') setTimeout(() => campoCodice.current?.focus(), 50) }, [passo])

    if (!aperto) return null

    const cambia = (k) => (e) => {
        let v = e.target.value
        // prefisso incollato insieme al numero: lo sposta nella tendina
        if (k === 'numero') {
            const staccato = staccaPrefisso(v)
            if (staccato) { setCampi(c => ({ ...c, prefisso: staccato.prefisso, numero: staccato.numero })); return }
        }
        setCampi(c => ({ ...c, [k]: v }))
    }

    async function chiediCodice(e) {
        e.preventDefault()
        if (anteprima) return
        if (![campi.nome, campi.cognome, campi.email, campi.numero, campi.messaggio].every(x => x.trim())) { setErrore(t('contatto.campi')); return }
        if (!emailValida(campi.email)) { setErrore(t('contatto.email_non_valida')); return }
        const erroreTel = erroreTelefono(campi.prefisso, campi.numero)
        if (erroreTel) { setErrore(erroreTel); return }
        setOccupato(true)
        setErrore('')
        try {
            const r = await chiediCodiceContatto({
                slug: scheda.slug, nome: campi.nome.trim(), cognome: campi.cognome.trim(), email: campi.email.trim(),
                telefono: componiTelefono(campi.prefisso, campi.numero), messaggio: campi.messaggio.trim(), sito_web: campi.sito_web,
            })
            if (r?.ok === false) throw new Error(r.error ?? '')
            setRichiestaId(r?.richiesta_id ?? null)
            setCodice('')
            setAttesa(ATTESA_RIMANDA)
            setPasso('codice')
        } catch (err) {
            setErrore(err?.message && err.message.length < 160 ? err.message : t('contatto.errore'))
        }
        setOccupato(false)
    }

    async function conferma(e) {
        e.preventDefault()
        if (!/^\d{6}$/.test(codice)) { setErrore(t('contatto.codice_incompleto')); return }
        setOccupato(true)
        setErrore('')
        setAvviso('')
        try {
            const r = await confermaContatto(richiestaId, codice)
            if (r?.ok === false) throw new Error(r.error ?? '')
            setPasso('inviato')
            setCampi(VUOTO)
        } catch (err) {
            setErrore(err?.message && err.message.length < 160 ? err.message : t('contatto.errore'))
        }
        setOccupato(false)
    }

    async function rimanda() {
        if (attesa > 0 || !richiestaId) return
        setErrore('')
        try {
            const r = await rimandaCodiceContatto(richiestaId)
            if (r?.ok === false) throw new Error(r.error ?? '')
            setAvviso(t('contatto.rimandato'))
            setAttesa(ATTESA_RIMANDA)
        } catch (err) {
            setErrore(err?.message && err.message.length < 160 ? err.message : t('contatto.errore'))
        }
    }

    const input = 'w-full bg-petrolio border border-white/10 text-nebbia font-body text-sm px-4 py-2.5 outline-none focus:border-oro/50 placeholder:text-nebbia/25'
    const etichetta = 'block font-body text-xs text-nebbia/40 tracking-widest uppercase mb-1.5'

    return (
        <div className="fixed inset-0 !m-0 z-[60] flex items-end sm:items-center justify-center p-0 sm:p-4" role="dialog" aria-modal="true" aria-labelledby="titolo-contatto">
            <div className="absolute inset-0 bg-black/70" onClick={onChiudi} />
            <div className="relative w-full sm:max-w-lg max-h-[92vh] overflow-y-auto bg-slate border border-white/10 p-6 space-y-4">
                <div className="flex items-start justify-between gap-3">
                    <div>
                        <h2 id="titolo-contatto" className="font-display text-2xl text-nebbia">
                            {passo === 'codice' ? t('contatto.codice_titolo') : t('contatto.titolo', { nome })}
                        </h2>
                        {passo === 'dati' && <p className="font-body text-xs text-nebbia/45 mt-1">{t('contatto.intro')}</p>}
                    </div>
                    <button type="button" onClick={onChiudi} aria-label={t('contatto.chiudi')} className="p-2 -m-2 text-nebbia/40 hover:text-nebbia">
                        <X size={18} />
                    </button>
                </div>

                {passo === 'inviato' && (
                    <div className="p-4 bg-salvia/5 border border-salvia/25 space-y-1">
                        <p className="font-body text-sm text-salvia flex items-center gap-2"><CheckCircle size={15} /> {t('contatto.inviato_titolo')}</p>
                        <p className="font-body text-xs text-nebbia/55">{t('contatto.inviato_testo', { nome })}</p>
                    </div>
                )}

                {passo === 'codice' && (
                    <form onSubmit={conferma} className="space-y-4" noValidate>
                        <p className="font-body text-sm text-nebbia/65 leading-relaxed flex gap-2">
                            <Mail size={16} className="text-oro/70 shrink-0 mt-0.5" />
                            <span><Trans t={t} i18nKey="contatto.codice_testo" values={{ email: campi.email.trim() }} components={{ b: <strong className="text-nebbia font-medium break-all" /> }} /></span>
                        </p>
                        <div>
                            <label className={etichetta} htmlFor="ct-codice">{t('contatto.codice_campo')}</label>
                            <input id="ct-codice" ref={campoCodice} inputMode="numeric" autoComplete="one-time-code" maxLength={6}
                                value={codice} onChange={e => setCodice(e.target.value.replace(/\D/g, '').slice(0, 6))}
                                className={`${input} text-center font-display text-3xl tracking-[0.5em] py-3`} placeholder="••••••" />
                            <p className="font-body text-[11px] text-nebbia/35 mt-1.5">{t('contatto.spam')}</p>
                        </div>
                        {errore && <p className="flex items-center gap-2 text-red-400 text-xs font-body p-3 bg-red-900/10 border border-red-500/20"><AlertCircle size={14} className="shrink-0" /> {errore}</p>}
                        {avviso && !errore && <p className="font-body text-xs text-salvia">{avviso}</p>}
                        <button type="submit" disabled={occupato || codice.length !== 6} className="btn-primary w-full justify-center flex items-center gap-2 text-sm disabled:opacity-40">
                            <Send size={14} /> {occupato ? t('contatto.confermando') : t('contatto.conferma')}
                        </button>
                        <div className="flex flex-wrap items-center justify-between gap-2">
                            <button type="button" onClick={() => { setPasso('dati'); setErrore('') }} className="inline-flex items-center gap-1 font-body text-xs text-nebbia/45 hover:text-nebbia">
                                <ArrowLeft size={12} /> {t('contatto.cambia')}
                            </button>
                            {attesa > 0
                                ? <span className="font-body text-[11px] text-nebbia/35">{t('contatto.rimanda_tra', { secondi: attesa })}</span>
                                : <button type="button" onClick={rimanda} className="font-body text-xs text-oro hover:text-oro/75">{t('contatto.rimanda')}</button>}
                        </div>
                    </form>
                )}

                {passo === 'dati' && (
                    <form onSubmit={chiediCodice} className="space-y-3" noValidate>
                        {anteprima && <p className="font-body text-xs text-amber-400/80 bg-amber-900/10 border border-amber-500/25 px-3 py-2">{t('contatto.anteprima')}</p>}
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                            <div>
                                <label className={etichetta} htmlFor="ct-nome">{t('contatto.nome')}</label>
                                <input id="ct-nome" ref={primo} className={input} value={campi.nome} onChange={cambia('nome')} autoComplete="given-name" maxLength={60} />
                            </div>
                            <div>
                                <label className={etichetta} htmlFor="ct-cognome">{t('contatto.cognome')}</label>
                                <input id="ct-cognome" className={input} value={campi.cognome} onChange={cambia('cognome')} autoComplete="family-name" maxLength={60} />
                            </div>
                        </div>
                        <div>
                            <label className={etichetta} htmlFor="ct-email">{t('contatto.email')}</label>
                            <input id="ct-email" type="email" className={input} value={campi.email} onChange={cambia('email')} autoComplete="email" maxLength={160} />
                        </div>
                        <div>
                            <label className={etichetta} htmlFor="ct-tel">{t('contatto.telefono')}</label>
                            <div className="flex gap-2">
                                <select aria-label={t('contatto.prefisso')} value={campi.prefisso} onChange={cambia('prefisso')}
                                    className="bg-petrolio border border-white/10 text-nebbia font-body text-sm px-2 py-2.5 outline-none focus:border-oro/50 shrink-0">
                                    {PREFISSI.map(p => <option key={p.v} value={p.v} title={p.paese}>{p.l}</option>)}
                                </select>
                                <input id="ct-tel" type="tel" className={input} value={campi.numero} onChange={cambia('numero')}
                                    autoComplete="tel-national" placeholder={t('contatto.telefono_placeholder')} maxLength={20} />
                            </div>
                        </div>
                        <div>
                            <label className={etichetta} htmlFor="ct-msg">{t('contatto.messaggio')}</label>
                            <textarea id="ct-msg" rows={4} className={`${input} resize-y`} value={campi.messaggio} onChange={cambia('messaggio')}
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
                        <button type="submit" disabled={anteprima || occupato} className="btn-primary w-full justify-center flex items-center gap-2 text-sm disabled:opacity-40">
                            <Send size={14} /> {occupato ? t('contatto.inviando') : t('contatto.invia')}
                        </button>
                    </form>
                )}
            </div>
        </div>
    )
}
