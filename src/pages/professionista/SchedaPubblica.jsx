// src/pages/professionista/SchedaPubblica.jsx
//
// «Trova il tuo professionista», lato professionista (23-11-2026). Quattro passi, sempre in vista:
// documenti verificati → scheda completa → abbonamento (10 €/mese o 99 €/anno) → «Visibile a tutti».
// Sotto, il modulo a sinistra e a destra l'anteprima: la stessa scheda che vede il cliente.
// La vede anche chi non ha un piano Lexum (ruolo user con professione dichiarata alla verifica).

import { useCallback, useEffect, useRef, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import {
    Check, AlertCircle, CheckCircle, Camera, Search, Eye, Pencil, Inbox, BadgeCheck, FileText, CreditCard,
    Globe2, X, Loader2, Mail, Trash2,
} from 'lucide-react'
import { PageHeader } from '@/components/shared'
import { useAuth } from '@/context/AuthContext'
import SchedaCard from '@/components/scheda/SchedaCard'
import SchedaCompleta from '@/components/scheda/SchedaCompleta'
import MappaStudio from '@/components/scheda/MappaStudio'
import ModuloContatto from '@/components/scheda/ModuloContatto'
import FotoProfessionista from '@/components/scheda/FotoProfessionista'
import MessaggiScheda from '@/components/scheda/MessaggiScheda'
import { gestisciAbbonamento, StatoRinnovo } from '@/components/ContoPrivato'
import { apriCassa } from '@/lib/pagamentoOnline'
import { formatPrezzo } from '@/lib/prezzi'
import {
    AREE, LINGUE, MAX_AREE, MAX_PRESENTAZIONE, PROFESSIONI, PROVINCE, SCHEDA_VUOTA,
    professioneDi, schedaDalProfilo, perModulo, impronta, campiMancanti, cercaSullaMappa,
    leggiMiaScheda, salvaScheda, impostaVisibile, statoScheda, prodottiScheda, richiesteRicevute,
    caricaFoto, eliminaFoto, messaggioErrore, nomeCompleto,
} from '@/lib/schedaProfessionista'

const INPUT = 'w-full bg-petrolio border border-white/10 text-nebbia font-body text-sm px-4 py-2.5 outline-none focus:border-oro/50 placeholder:text-nebbia/25'
const ETICHETTA = 'block font-body text-xs text-nebbia/40 tracking-widest uppercase mb-1.5'
const PROVINCE_ORDINATE = Object.entries(PROVINCE).sort((a, b) => a[1].localeCompare(b[1], 'it'))

function Campo({ label, children, nota }) {
    return (
        <div>
            <label className={ETICHETTA}>{label}</label>
            {children}
            {nota && <p className="font-body text-[11px] text-nebbia/30 mt-1">{nota}</p>}
        </div>
    )
}

function Riquadro({ titolo, sottotitolo, children }) {
    return (
        <section className="bg-slate border border-white/5 p-5 sm:p-6 space-y-4">
            <div>
                <p className="section-label !mb-1">{titolo}</p>
                {sottotitolo && <p className="font-body text-xs text-nebbia/40">{sottotitolo}</p>}
            </div>
            {children}
        </section>
    )
}

function Gettone({ attivo, onClick, children, disabilitato }) {
    return (
        <button type="button" onClick={onClick} disabled={disabilitato && !attivo} aria-pressed={attivo}
            className={`font-body text-xs px-3 py-1.5 border transition-colors disabled:opacity-30 ${attivo
                ? 'bg-oro/15 border-oro/50 text-oro'
                : 'bg-petrolio/60 border-white/10 text-nebbia/60 hover:border-oro/30 hover:text-nebbia'}`}>
            {attivo && <Check size={11} className="inline -mt-0.5 mr-1" />}{children}
        </button>
    )
}

// Un passo della striscia in alto: fatto (verde), da fare (ambra) o in attesa
function Passo({ numero, titolo, fatto, children }) {
    return (
        <div className={`bg-slate border p-4 flex flex-col gap-2 ${fatto ? 'border-salvia/25' : 'border-white/8'}`}>
            <div className="flex items-center gap-2.5">
                <span className={`w-6 h-6 flex items-center justify-center font-body text-[11px] border shrink-0 ${fatto ? 'border-salvia/40 bg-salvia/15 text-salvia' : 'border-white/15 text-nebbia/45'}`}>
                    {fatto ? <Check size={12} /> : numero}
                </span>
                <p className={`font-body text-sm ${fatto ? 'text-nebbia' : 'text-nebbia/80'}`}>{titolo}</p>
            </div>
            <div className="font-body text-xs text-nebbia/50 leading-relaxed space-y-2">{children}</div>
        </div>
    )
}

export default function SchedaPubblica() {
    const { user, profile } = useAuth()
    const [parametri, setParametri] = useSearchParams()
    const professione = professioneDi(profile)
    const daPrivato = profile?.role === 'user'
    const percorso = daPrivato ? '/area/scheda-pubblica' : '/scheda-pubblica'

    const [caricata, setCaricata] = useState(false)
    const [erroreCarica, setErroreCarica] = useState('')
    const [scheda, setScheda] = useState(SCHEDA_VUOTA)
    const [salvata, setSalvata] = useState(null)
    const [stato, setStato] = useState(null)
    const [prodotti, setProdotti] = useState([])
    const [richieste, setRichieste] = useState([])

    const [fotoFile, setFotoFile] = useState(null)
    const [fotoLocale, setFotoLocale] = useState(null)
    const fotoDaTogliere = useRef(null)
    const [salvando, setSalvando] = useState(false)
    const [esito, setEsito] = useState(null)
    const [cercando, setCercando] = useState(false)
    const [avvisoMappa, setAvvisoMappa] = useState('')
    const [indirizzoCambiato, setIndirizzoCambiato] = useState(false)
    const [vistaMobile, setVistaMobile] = useState('modifica')
    const [completaAperta, setCompletaAperta] = useState(false)
    const [scriviAnteprima, setScriviAnteprima] = useState(false)
    const [acquistando, setAcquistando] = useState(null)
    const [erroreCassa, setErroreCassa] = useState('')
    const [attesaPagamento, setAttesaPagamento] = useState(false)
    const [cambiandoVisibile, setCambiandoVisibile] = useState(false)
    const [gestendo, setGestendo] = useState(false)

    const carica = useCallback(async () => {
        if (!user?.id || !professione) return
        try {
            const [mia, st, pr, rq] = await Promise.all([
                leggiMiaScheda(user.id), statoScheda(), prodottiScheda(), richiesteRicevute().catch(() => []),
            ])
            const s = perModulo(mia ?? schedaDalProfilo(profile, professione))
            setScheda(s)
            setSalvata(mia ? impronta(s) : null)
            setStato(st)
            setProdotti(pr)
            setRichieste(rq)
            setErroreCarica('')
        } catch (e) {
            setErroreCarica(messaggioErrore(e))
        }
        setCaricata(true)
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [user?.id, professione])

    useEffect(() => { carica() }, [carica])

    // Di ritorno dalla cassa: il pagamento arriva dal webhook, si aspetta qualche secondo
    useEffect(() => {
        if (parametri.get('success') !== '1' || !caricata) return
        setAttesaPagamento(true)
        let volte = 0
        const giro = setInterval(async () => {
            volte += 1
            const st = await statoScheda().catch(() => null)
            if (st) setStato(st)
            if (st?.abbonamento_valido || volte >= 15) {
                clearInterval(giro)
                setAttesaPagamento(false)
                const p = new URLSearchParams(parametri)
                p.delete('success')
                setParametri(p, { replace: true })
            }
        }, 2000)
        return () => clearInterval(giro)
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [caricata])

    useEffect(() => () => { if (fotoLocale) URL.revokeObjectURL(fotoLocale) }, [fotoLocale])

    if (!profile) return null

    if (!professione) {
        return (
            <div className="space-y-5 max-w-2xl">
                <PageHeader label="Trova il tuo professionista" title="La scheda pubblica" />
                <div className="bg-slate border border-white/5 p-6 space-y-3">
                    <p className="font-body text-sm text-nebbia/70 leading-relaxed">
                        La scheda in «Trova il tuo professionista» è per avvocati e commercialisti. Per crearla indica la tua professione
                        e carica il documento d'identità e l'iscrizione all'albo.
                    </p>
                    <Link to="/verifica" className="btn-primary inline-flex items-center gap-2 text-sm">Completa il profilo</Link>
                </div>
            </div>
        )
    }

    const mancanti = campiMancanti(scheda)
    const modificata = salvata === null || impronta(scheda) !== salvata || !!fotoFile
    const verificato = stato?.verificato === true
    const abbonamento = stato?.abbonamento ?? null
    const abbonamentoValido = stato?.abbonamento_valido === true
    const completa = mancanti.length === 0 && !modificata
    const pubblicabile = verificato && completa && abbonamentoValido && !stato?.nascosta_admin
    const visibile = scheda.visibile === true && stato?.pubblica === true
    const opzioni = PROFESSIONI[professione]
    const aree = AREE[professione] ?? []
    const mensile = prodotti.find(p => p.codice === 'scheda_mese')
    const annuale = prodotti.find(p => p.codice === 'scheda_anno')
    const risparmio = mensile && annuale ? Math.round(Number(mensile.prezzo) * 12 - Number(annuale.prezzo)) : 0
    const linkProfilo = daPrivato ? '/area/profilo' : '/profilo'

    const imposta = (k) => (e) => {
        const v = e?.target ? (e.target.type === 'checkbox' ? e.target.checked : e.target.value) : e
        setScheda(s => ({ ...s, [k]: v }))
        if (['indirizzo', 'civico', 'cap', 'comune', 'provincia'].includes(k) && scheda.lat != null) setIndirizzoCambiato(true)
        setEsito(null)
    }
    const alterna = (k, valore, massimo) => setScheda(s => {
        const elenco = s[k] ?? []
        if (elenco.includes(valore)) return { ...s, [k]: elenco.filter(x => x !== valore) }
        if (massimo && elenco.length >= massimo) return s
        return { ...s, [k]: [...elenco, valore] }
    })

    function scegliFoto(e) {
        const file = e.target.files?.[0]
        e.target.value = ''
        if (!file) return
        if (!file.type.startsWith('image/')) { setEsito({ tipo: 'errore', testo: 'Scegli un\'immagine (JPG, PNG o WebP).' }); return }
        if (file.size > 12 * 1024 * 1024) { setEsito({ tipo: 'errore', testo: 'La foto è troppo grande: al massimo 12 MB.' }); return }
        if (fotoLocale) URL.revokeObjectURL(fotoLocale)
        setFotoFile(file)
        setFotoLocale(URL.createObjectURL(file))
        setEsito(null)
    }

    function togliFoto() {
        if (scheda.foto_path) fotoDaTogliere.current = scheda.foto_path
        if (fotoLocale) URL.revokeObjectURL(fotoLocale)
        setFotoFile(null)
        setFotoLocale(null)
        setScheda(s => ({ ...s, foto_path: null }))
    }

    async function trovaSullaMappa() {
        setCercando(true)
        setAvvisoMappa('')
        try {
            const punto = await cercaSullaMappa(scheda)
            if (punto) {
                setScheda(s => ({ ...s, ...punto }))
                setIndirizzoCambiato(false)
            } else {
                setAvvisoMappa('Non trovo questo indirizzo. Controlla via e comune, oppure clicca sulla mappa nel punto giusto.')
            }
        } catch {
            setAvvisoMappa('La ricerca sulla mappa non risponde: riprova tra poco, oppure clicca sulla mappa nel punto giusto.')
        }
        setCercando(false)
    }

    async function salva() {
        setSalvando(true)
        setEsito(null)
        try {
            let foto_path = scheda.foto_path
            const vecchia = fotoFile ? scheda.foto_path : null
            if (fotoFile) foto_path = await caricaFoto(user.id, fotoFile)
            const riga = await salvaScheda(user.id, { ...scheda, foto_path })
            const s = perModulo(riga)
            setScheda(s)
            setSalvata(impronta(s))
            setFotoFile(null)
            for (const p of [vecchia, fotoDaTogliere.current]) if (p && p !== s.foto_path) eliminaFoto(p).catch(() => { })
            fotoDaTogliere.current = null
            setStato(await statoScheda())
            setEsito({ tipo: 'ok', testo: 'Scheda salvata.' })
        } catch (e) {
            setEsito({ tipo: 'errore', testo: messaggioErrore(e) })
        }
        setSalvando(false)
    }

    async function cambiaVisibile(v) {
        setCambiandoVisibile(true)
        setEsito(null)
        try {
            const riga = await impostaVisibile(user.id, v)
            setScheda(s => ({ ...s, visibile: riga.visibile }))
            setStato(await statoScheda())
        } catch (e) {
            setEsito({ tipo: 'errore', testo: messaggioErrore(e) })
        }
        setCambiandoVisibile(false)
    }

    async function attiva(prodotto) {
        setAcquistando(prodotto.id)
        setErroreCassa('')
        try {
            await apriCassa({ prodottoId: prodotto.id, ritorno: `${percorso}?success=1`, importo: prodotto.prezzo })
        } catch (e) {
            setErroreCassa(e?.message ?? 'La cassa non risponde: riprova tra poco.')
            setAcquistando(null)
        }
    }

    async function gestisci(azione) {
        if (!abbonamento) return
        setGestendo(true)
        const r = await gestisciAbbonamento(azione, abbonamento.id, abbonamento.prodotto_id)
        if (r?.ok === false) setErroreCassa(r.error ?? 'Operazione non riuscita.')
        setStato(await statoScheda().catch(() => stato))
        setGestendo(false)
    }

    const anteprima = { ...scheda, professione, slug: 'anteprima' }
    const nuoviMessaggi = richieste.filter(r => !r.letto_il).length
    // Le richieste di contatto si vedono con il pacchetto; chi l'ha lasciato scadere tiene quelle già arrivate
    const haPacchetto = !!abbonamento || richieste.length > 0

    // Lo stesso segnaposto per la mappa del modulo (telefono) e per quella dell'anteprima (computer)
    const puntiStudio = scheda.lat != null ? [{ id: 'studio', lat: scheda.lat, lng: scheda.lng, titolo: scheda.studio || nomeCompleto(scheda) }] : []
    const spostaStudio = ({ lat, lng }) => { setScheda(s => ({ ...s, lat, lng })); setIndirizzoCambiato(false); setEsito(null) }
    const suggerimentoMappa = scheda.lat != null
        ? 'Se il segnaposto non è sulla porta dello studio, trascinalo o clicca sulla mappa nel punto giusto.'
        : 'Premi «Trova sulla mappa», oppure clicca sulla mappa nel punto dello studio.'

    // Perché l'interruttore è spento
    const perche = !verificato ? 'Per accenderlo servono i documenti verificati.'
        : mancanti.length ? 'Per accenderlo completa la scheda.'
            : modificata ? 'Per accenderlo, prima salva la scheda.'
                : !abbonamentoValido ? 'Per accenderlo serve l\'abbonamento attivo.'
                    : stato?.nascosta_admin ? 'La scheda è sospesa: scrivi all\'assistenza.'
                        : ''

    if (!caricata) {
        return <div className="flex items-center gap-2 text-nebbia/40 font-body text-sm p-6"><Loader2 size={16} className="animate-spin" /> Carico la tua scheda…</div>
    }

    return (
        <div className="space-y-5">
            <PageHeader
                label="Trova il tuo professionista"
                title="La tua scheda pubblica"
                subtitle="Compila la scheda, guarda come ti vedono i clienti, attiva l'abbonamento e rendila visibile a tutti."
                action={visibile && scheda.slug ? (
                    <a href={`/trova-professionista/${scheda.slug}`} target="_blank" rel="noopener noreferrer"
                        className="inline-flex items-center gap-1.5 font-body text-xs text-oro border border-oro/30 px-3 py-2 hover:bg-oro/10">
                        <Globe2 size={13} /> Apri la scheda pubblica
                    </a>
                ) : null}
            />

            {erroreCarica && (
                <div className="flex items-center gap-2 text-red-400 text-xs font-body p-3 bg-red-900/10 border border-red-500/20"><AlertCircle size={14} /> {erroreCarica}</div>
            )}

            {/* ── I quattro passi ─────────────────────────────── */}
            <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-3">
                <Passo numero={1} titolo="Documenti verificati" fatto={verificato}>
                    {verificato ? <p>Identità e iscrizione all'albo controllate: sulla scheda compare «Verificato».</p>
                        : stato?.verifica === 'pending' ? <p>Documenti ricevuti, in verifica. Intanto compila la scheda.</p>
                            : (
                                <>
                                    <p>{stato?.verifica === 'rejected' ? 'I documenti non sono stati approvati: ricaricali.' : 'Carica il documento d\'identità e l\'iscrizione all\'albo.'}</p>
                                    {daPrivato
                                        ? <Link to="/verifica" className="inline-flex items-center gap-1 text-oro hover:text-oro/75"><FileText size={12} /> Carica i documenti</Link>
                                        : <Link to="/verifica-documenti" className="inline-flex items-center gap-1 text-oro hover:text-oro/75"><FileText size={12} /> Carica i documenti</Link>}
                                </>
                            )}
                </Passo>

                <Passo numero={2} titolo="Scheda completa" fatto={completa}>
                    {completa ? <p>Tutto quello che serve c'è. Puoi sempre migliorarla.</p>
                        : mancanti.length ? <p>Manca: {mancanti.join(', ')}.</p>
                            : <p>Ci sono modifiche da salvare.</p>}
                </Passo>

                <Passo numero={3} titolo="Abbonamento" fatto={abbonamentoValido}>
                    {attesaPagamento && !abbonamentoValido ? (
                        <p className="flex items-center gap-1.5 text-oro"><Loader2 size={12} className="animate-spin" /> Pagamento ricevuto: attivo l'abbonamento…</p>
                    ) : abbonamentoValido && abbonamento ? (
                        <>
                            <p className="text-nebbia/70">{abbonamento.codice === 'scheda_anno' ? 'Annuale' : 'Mensile'} · {formatPrezzo(abbonamento.prezzo)}</p>
                            <StatoRinnovo abbonamento={abbonamento} />
                            <p>Le richieste di contatto dei clienti ti arrivano per email e le trovi {daPrivato
                                ? <a href="#richieste" className="text-oro hover:text-oro/75">qui sotto</a>
                                : <Link to="/assistenza?tab=scheda" className="text-oro hover:text-oro/75">in «Messaggi»</Link>}.</p>
                            {abbonamento.fornitore === 'tagada' && (
                                abbonamento.stato === 'disdetto'
                                    ? <button type="button" onClick={() => gestisci('riattiva')} disabled={gestendo} className="text-oro hover:text-oro/75 disabled:opacity-40">Riattiva il rinnovo</button>
                                    : <button type="button" onClick={() => gestisci('disdici')} disabled={gestendo} className="text-nebbia/35 hover:text-nebbia/60 text-[11px] disabled:opacity-40">Disdici</button>
                            )}
                        </>
                    ) : (
                        <>
                            {/* 27-11-2026: cosa si compra, detto prima di comprarlo */}
                            <ul className="space-y-1">
                                {[
                                    'La tua scheda in «Trova il tuo professionista», con mappa e contatti',
                                    `Le richieste di contatto dei clienti, per email e ${daPrivato ? 'in questa pagina' : 'in «Messaggi»'}`,
                                    'Rinnovo automatico, disdici quando vuoi',
                                ].map(x => <li key={x} className="flex items-start gap-1.5"><Check size={11} className="text-oro/70 shrink-0 mt-0.5" /> {x}</li>)}
                            </ul>
                            <div className="grid grid-cols-2 gap-2">
                                {[mensile, annuale].filter(Boolean).map(p => (
                                    <button key={p.id} type="button" onClick={() => attiva(p)} disabled={!!acquistando}
                                        className={`text-left px-3 py-2 border transition-colors disabled:opacity-50 ${p.codice === 'scheda_anno' ? 'border-oro/40 bg-oro/5 hover:bg-oro/10' : 'border-white/10 hover:border-oro/30'}`}>
                                        <span className="block font-display text-lg text-nebbia leading-none">{formatPrezzo(p.prezzo)}</span>
                                        <span className="block text-[10px] uppercase tracking-widest text-nebbia/45 mt-1">{p.codice === 'scheda_anno' ? 'all\'anno' : 'al mese'}</span>
                                        {p.codice === 'scheda_anno' && risparmio > 0 && <span className="block text-[10px] text-oro mt-0.5">risparmi {formatPrezzo(risparmio)}</span>}
                                        {acquistando === p.id && <Loader2 size={12} className="animate-spin text-oro mt-1" />}
                                    </button>
                                ))}
                            </div>
                            {prodotti.length === 0 && <p className="text-amber-400/80">Abbonamento non ancora disponibile.</p>}
                        </>
                    )}
                    {erroreCassa && (
                        <p className="text-red-400">
                            {erroreCassa}{/dati di fatturazione/i.test(erroreCassa) && <> <Link to={linkProfilo} className="underline text-oro">Vai al profilo</Link></>}
                        </p>
                    )}
                </Passo>

                <Passo numero={4} titolo="Visibile a tutti" fatto={visibile}>
                    <label className={`flex items-center justify-between gap-3 ${pubblicabile || scheda.visibile ? 'cursor-pointer' : 'cursor-not-allowed'}`}>
                        <span className={visibile ? 'text-salvia' : ''}>{visibile ? 'Compari in «Trova il tuo professionista».' : 'Non compari ancora nell\'elenco.'}</span>
                        <span className="relative inline-flex shrink-0">
                            <input type="checkbox" className="sr-only peer" checked={scheda.visibile === true}
                                disabled={cambiandoVisibile || (!pubblicabile && !scheda.visibile)}
                                onChange={e => cambiaVisibile(e.target.checked)} aria-label="Visibile a tutti" />
                            <span className="w-11 h-6 bg-petrolio border border-white/15 peer-checked:bg-salvia/30 peer-checked:border-salvia/60 transition-colors peer-disabled:opacity-40" />
                            <span className="absolute top-1 left-1 w-4 h-4 bg-nebbia/50 peer-checked:bg-salvia peer-checked:translate-x-5 transition-transform" />
                        </span>
                    </label>
                    {!visibile && perche && <p className="text-nebbia/35">{perche}</p>}
                    {scheda.visibile && !visibile && stato && !abbonamentoValido && <p className="text-amber-400/80">L'abbonamento è scaduto: la scheda è nascosta finché non lo rinnovi.</p>}
                </Passo>
            </div>

            {/* Telefono: modifica o anteprima */}
            <div className="lg:hidden grid grid-cols-2 border border-white/10">
                {[['modifica', 'Modifica', Pencil], ['anteprima', 'Anteprima', Eye]].map(([k, l, I]) => (
                    <button key={k} type="button" onClick={() => setVistaMobile(k)}
                        className={`flex items-center justify-center gap-1.5 py-2.5 font-body text-xs ${vistaMobile === k ? 'bg-oro/10 text-oro' : 'text-nebbia/50'}`}>
                        <I size={13} /> {l}
                    </button>
                ))}
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-[minmax(0,1fr)_400px] gap-5 items-start">
                {/* ── Il modulo ─────────────────────────────── */}
                <div className={`space-y-5 ${vistaMobile === 'anteprima' ? 'hidden lg:block' : ''}`}>
                    <Riquadro titolo="Chi sei" sottotitolo="Come ti presenti a chi cerca un professionista.">
                        <div className="flex items-center gap-4">
                            <FotoProfessionista scheda={scheda} fotoLocale={fotoLocale} className="w-20 h-20" testo="text-2xl" />
                            <div className="space-y-2">
                                <div className="flex flex-wrap gap-2">
                                    <label className="inline-flex items-center gap-1.5 px-3 py-1.5 border border-white/10 hover:border-oro/30 font-body text-xs text-nebbia/70 cursor-pointer">
                                        <Camera size={13} /> {scheda.foto_path || fotoLocale ? 'Cambia foto' : 'Carica una foto'}
                                        <input type="file" accept="image/*" className="sr-only" onChange={scegliFoto} />
                                    </label>
                                    {(scheda.foto_path || fotoLocale) && (
                                        <button type="button" onClick={togliFoto} className="inline-flex items-center gap-1.5 px-3 py-1.5 border border-white/10 hover:border-red-400/40 font-body text-xs text-nebbia/45 hover:text-red-300">
                                            <Trash2 size={12} /> Togli
                                        </button>
                                    )}
                                </div>
                                <p className="font-body text-[11px] text-nebbia/30">Facoltativa. Meglio un primo piano su uno sfondo semplice.</p>
                            </div>
                        </div>
                        <div className="grid grid-cols-1 sm:grid-cols-[120px_1fr_1fr] gap-3">
                            <Campo label="Titolo">
                                <select className={INPUT} value={scheda.titolo} onChange={imposta('titolo')}>
                                    <option value="">—</option>
                                    {opzioni.titoli.map(x => <option key={x} value={x}>{x}</option>)}
                                </select>
                            </Campo>
                            <Campo label="Nome"><input className={INPUT} value={scheda.nome} onChange={imposta('nome')} maxLength={60} /></Campo>
                            <Campo label="Cognome"><input className={INPUT} value={scheda.cognome} onChange={imposta('cognome')} maxLength={60} /></Campo>
                        </div>
                        <Campo label="Studio" nota="Il nome dello studio, se ne hai uno.">
                            <input className={INPUT} value={scheda.studio} onChange={imposta('studio')} placeholder="Es. Studio Legale Rossi" maxLength={120} />
                        </Campo>
                        <div className="grid grid-cols-1 sm:grid-cols-[1fr_160px] gap-3">
                            <Campo label="Ordine di appartenenza">
                                <input className={INPUT} value={scheda.ordine} onChange={imposta('ordine')} placeholder={opzioni.ordine} maxLength={120} />
                            </Campo>
                            <Campo label="Iscritto dal">
                                <input className={INPUT} inputMode="numeric" value={scheda.anno_iscrizione} placeholder="Es. 2012" maxLength={4}
                                    onChange={e => imposta('anno_iscrizione')(e.target.value.replace(/\D/g, '').slice(0, 4))} />
                            </Campo>
                        </div>
                    </Riquadro>

                    <Riquadro titolo="Di cosa ti occupi" sottotitolo={`Scegli fino a ${MAX_AREE} aree: sono le parole con cui i clienti ti cercano.`}>
                        <div className="flex flex-wrap gap-2">
                            {aree.map(([codice, nome]) => (
                                <Gettone key={codice} attivo={scheda.aree.includes(codice)} disabilitato={scheda.aree.length >= MAX_AREE}
                                    onClick={() => alterna('aree', codice, MAX_AREE)}>{nome}</Gettone>
                            ))}
                        </div>
                        <Campo label="Presentazione" nota={`${scheda.presentazione.length}/${MAX_PRESENTAZIONE} · Informazioni vere e corrette: niente confronti con i colleghi né promesse di risultato.`}>
                            <textarea className={`${INPUT} resize-y`} rows={5} maxLength={MAX_PRESENTAZIONE} value={scheda.presentazione}
                                onChange={imposta('presentazione')} placeholder="Come lavori, per chi, da quanto tempo. Due o tre frasi bastano." />
                        </Campo>
                        <Campo label="Parli anche">
                            <div className="flex flex-wrap gap-2">
                                {LINGUE.map(l => <Gettone key={l} attivo={scheda.lingue.includes(l)} onClick={() => alterna('lingue', l)}>{l}</Gettone>)}
                            </div>
                        </Campo>
                        <label className="flex items-center gap-2.5 font-body text-sm text-nebbia/70 cursor-pointer">
                            <input type="checkbox" checked={scheda.online} onChange={imposta('online')} className="accent-[#C9A45C] w-4 h-4" />
                            Ricevo anche online, in videochiamata
                        </label>
                    </Riquadro>

                    <Riquadro titolo="Dove ricevi" sottotitolo="L'indirizzo dello studio, con il segnaposto sulla mappa.">
                        <div className="grid grid-cols-1 sm:grid-cols-[1fr_110px] gap-3">
                            <Campo label="Indirizzo"><input className={INPUT} value={scheda.indirizzo} onChange={imposta('indirizzo')} placeholder="Es. Via Manzoni" maxLength={120} /></Campo>
                            <Campo label="Civico"><input className={INPUT} value={scheda.civico} onChange={imposta('civico')} maxLength={12} /></Campo>
                        </div>
                        <div className="grid grid-cols-1 sm:grid-cols-[110px_1fr_1fr] gap-3">
                            <Campo label="CAP"><input className={INPUT} inputMode="numeric" value={scheda.cap} onChange={imposta('cap')} maxLength={5} /></Campo>
                            <Campo label="Comune"><input className={INPUT} value={scheda.comune} onChange={imposta('comune')} maxLength={80} /></Campo>
                            <Campo label="Provincia">
                                <select className={INPUT} value={scheda.provincia} onChange={imposta('provincia')}>
                                    <option value="">—</option>
                                    {PROVINCE_ORDINATE.map(([sigla, nome]) => <option key={sigla} value={sigla}>{nome} ({sigla})</option>)}
                                </select>
                            </Campo>
                        </div>
                        <div className="flex flex-wrap items-center gap-3">
                            <button type="button" onClick={trovaSullaMappa} disabled={cercando || !scheda.comune.trim()}
                                className="inline-flex items-center gap-1.5 px-3 py-2 border border-oro/30 bg-oro/5 text-oro font-body text-xs hover:bg-oro/10 disabled:opacity-40">
                                {cercando ? <Loader2 size={13} className="animate-spin" /> : <Search size={13} />} Trova sulla mappa
                            </button>
                            {indirizzoCambiato && <p className="font-body text-[11px] text-amber-400/80">Hai cambiato l'indirizzo: premi «Trova sulla mappa» per spostare il segnaposto.</p>}
                        </div>
                        {avvisoMappa && <p className="font-body text-xs text-amber-400/80">{avvisoMappa}</p>}
                        {/* 27-11-2026: sul computer la mappa sta nell'anteprima, sempre in vista; sul telefono
                            anteprima e modulo sono due schede, quindi qui resta */}
                        <div className="lg:hidden space-y-3">
                            <MappaStudio punti={puntiStudio} spostabile onSposta={spostaStudio} className="h-64" etichetta="Posizione dello studio" />
                            <p className="font-body text-[11px] text-nebbia/30">{suggerimentoMappa}</p>
                        </div>
                        <p className="hidden lg:block font-body text-[11px] text-nebbia/30">
                            {scheda.lat != null
                                ? 'Il segnaposto è sulla mappa dell\'anteprima, qui a destra: se non è sulla porta dello studio, trascinalo o clicca nel punto giusto.'
                                : 'La mappa è nell\'anteprima, qui a destra: premi «Trova sulla mappa», oppure clicca sulla mappa nel punto dello studio.'}
                        </p>
                    </Riquadro>

                    <Riquadro titolo="Come contattarti" sottotitolo="Compare solo quello che scrivi. Il pulsante «Scrivi» c'è sempre.">
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                            <Campo label="Telefono"><input className={INPUT} type="tel" value={scheda.telefono} onChange={imposta('telefono')} placeholder="+39 02 1234567" maxLength={40} /></Campo>
                            <Campo label="Email pubblica"><input className={INPUT} type="email" value={scheda.email} onChange={imposta('email')} placeholder="studio@esempio.it" maxLength={160} /></Campo>
                        </div>
                        <Campo label="Sito"><input className={INPUT} value={scheda.sito} onChange={imposta('sito')} placeholder="www.studiorossi.it" maxLength={200} /></Campo>
                        <p className="font-body text-[11px] text-nebbia/35 flex items-start gap-1.5">
                            <Mail size={12} className="shrink-0 mt-0.5" /> I messaggi del pulsante «Scrivi» arrivano a {profile.email}, l'email con cui accedi a Lexum.
                        </p>
                    </Riquadro>

                    {/* Salva: sempre a portata di mano */}
                    <div className="sticky bottom-0 z-10 bg-petrolio/95 backdrop-blur border-t border-white/10 -mx-4 lg:mx-0 px-4 lg:px-0 py-3 flex flex-wrap items-center gap-3">
                        <button type="button" onClick={salva} disabled={salvando || !modificata} className="btn-primary text-sm flex items-center gap-2 disabled:opacity-40">
                            {salvando ? <Loader2 size={14} className="animate-spin" /> : <Check size={14} />} {salvata === null ? 'Salva la scheda' : 'Salva le modifiche'}
                        </button>
                        {esito?.tipo === 'ok' && <span className="font-body text-xs text-salvia flex items-center gap-1.5"><CheckCircle size={13} /> {esito.testo}</span>}
                        {esito?.tipo === 'errore' && <span className="font-body text-xs text-red-400 flex items-center gap-1.5"><AlertCircle size={13} /> {esito.testo}</span>}
                        {!esito && modificata && salvata !== null && <span className="font-body text-xs text-amber-400/80">Modifiche non salvate</span>}
                        {visibile && modificata && <span className="font-body text-[11px] text-nebbia/35">Chi cerca vede la versione salvata.</span>}
                    </div>
                </div>

                {/* ── L'anteprima ─────────────────────────────── */}
                <aside className={`lg:sticky lg:top-4 space-y-3 ${vistaMobile === 'modifica' ? 'hidden lg:block' : ''}`}>
                    <div className="flex items-center justify-between gap-2">
                        <p className="section-label !m-0">Anteprima</p>
                        <span className="font-body text-[11px] text-nebbia/35">Così ti vede chi cerca</span>
                    </div>
                    <SchedaCard scheda={anteprima} anteprima fotoLocale={fotoLocale} onScrivi={() => setScriviAnteprima(true)} />
                    <div className="hidden lg:block space-y-1.5">
                        <MappaStudio punti={puntiStudio} spostabile onSposta={spostaStudio} className="h-56" etichetta="Posizione dello studio" />
                        <p className="font-body text-[11px] text-nebbia/30">{suggerimentoMappa}</p>
                    </div>
                    <button type="button" onClick={() => setCompletaAperta(true)}
                        className="w-full flex items-center justify-center gap-2 py-2.5 border border-oro/30 text-oro font-body text-xs hover:bg-oro/10">
                        <Eye size={13} /> Guarda la scheda completa
                    </button>
                    <div className="bg-slate border border-white/5 p-4 space-y-1.5">
                        <p className="font-body text-xs text-nebbia/60 flex items-center gap-1.5"><BadgeCheck size={13} className="text-salvia" /> Chi cerca vede «Verificato» solo se i documenti sono approvati.</p>
                        <p className="font-body text-xs text-nebbia/60 flex items-center gap-1.5"><CreditCard size={13} className="text-oro/70" /> Nessuno paga per stare più in alto: l'ordine cambia ogni giorno.</p>
                    </div>
                </aside>
            </div>

            {/* ── Messaggi ricevuti (27-11-2026) ─────────────────────────────
                Chi ha un piano li trova in «Messaggi», scheda «Messaggi dalla scheda»; chi non ce l'ha
                (ruolo user) non ha quella pagina, e li vede qui sotto */}
            {!haPacchetto ? null : daPrivato ? (
                <section id="richieste" className="space-y-3 scroll-mt-24">
                    <p className="section-label !m-0 flex items-center gap-2"><Inbox size={14} className="text-oro/60" /> Richieste di contatto</p>
                    <MessaggiScheda linkScheda={null} />
                </section>
            ) : (
                <Link to="/assistenza?tab=scheda" className="flex items-center justify-between gap-3 bg-slate border border-white/5 hover:border-oro/25 p-4 sm:p-5 transition-colors">
                    <span className="flex items-center gap-2.5 font-body text-sm text-nebbia/75">
                        <Inbox size={15} className="text-oro/70" />
                        Le richieste di contatto dei clienti sono in «Messaggi»
                        {nuoviMessaggi > 0 && <span className="px-1.5 py-0.5 bg-oro/20 text-oro text-[10px] font-medium">{nuoviMessaggi} {nuoviMessaggi === 1 ? 'nuovo' : 'nuovi'}</span>}
                    </span>
                    <span className="font-body text-xs text-oro shrink-0">Apri →</span>
                </Link>
            )}

            {/* La scheda completa, a tutto schermo come la vede il cliente */}
            {completaAperta && (
                <div className="fixed inset-0 !m-0 z-50 bg-petrolio overflow-y-auto" role="dialog" aria-modal="true" aria-label="Anteprima della scheda completa">
                    <div className="sticky top-0 z-10 bg-amber-900/30 backdrop-blur border-b border-amber-500/30 px-4 py-2.5 flex items-center justify-between gap-3">
                        <p className="font-body text-xs text-amber-300">Anteprima: così vede la tua scheda chi la apre. {modificata ? 'Ci sono modifiche non ancora salvate.' : ''}</p>
                        <button type="button" onClick={() => setCompletaAperta(false)} className="inline-flex items-center gap-1 font-body text-xs text-nebbia/70 hover:text-nebbia border border-white/15 px-3 py-1.5">
                            <X size={13} /> Chiudi
                        </button>
                    </div>
                    <div className="max-w-5xl mx-auto px-4 sm:px-6 py-10">
                        <SchedaCompleta scheda={anteprima} anteprima fotoLocale={fotoLocale} />
                    </div>
                </div>
            )}

            <ModuloContatto scheda={anteprima} aperto={scriviAnteprima} onChiudi={() => setScriviAnteprima(false)} anteprima />
        </div>
    )
}
