// src/pages/avvocato/Assistenza.jsx

import { useState, useEffect, useCallback, useRef } from 'react'
import { Link, useParams, useNavigate, useLocation, useSearchParams } from 'react-router-dom'
import { PageHeader, BackButton, Badge, InputField, TextareaField } from '@/components/shared'
import { Plus, Send, Search, AlertCircle, X, User, Building2, Check } from 'lucide-react'
import { supabase } from '@/lib/supabase'
import { idSupporto, idsSupporto, segnalaTicketAggiornato } from '@/lib/supporto'
import MessaggiScheda from '@/components/scheda/MessaggiScheda'
import { richiesteRicevute, statoScheda } from '@/lib/schedaProfessionista'

const ALIAS_ADMIN_NOME = 'Lexum'
const ALIAS_ADMIN_INIZIALE = 'L'
// Il nome del cliente porta alla sua scheda (/clienti/:id); Lexum e lo studio restano testo
const LINK_NOME = 'underline decoration-white/20 underline-offset-2 hover:text-oro hover:decoration-oro/50 transition-colors'

function displayNome(profilo, ruoloFallback = null) {
    const ruolo = profilo?.role ?? ruoloFallback
    if (ruolo === 'admin') return ALIAS_ADMIN_NOME
    if (!profilo) return '—'
    return `${profilo.nome ?? ''} ${profilo.cognome ?? ''}`.trim() || '—'
}

function ModalNuovoTicketCliente({ onClose, onCreato }) {
    const [titolo, setTitolo] = useState('')
    const [cerca, setCerca] = useState('')
    const [clienti, setClienti] = useState([])
    const [clienteSel, setClienteSel] = useState(null)
    const [loadingClienti, setLoadingClienti] = useState(true)
    const [dropdownOpen, setDropdownOpen] = useState(false)
    const [creando, setCreando] = useState(false)
    const [errore, setErrore] = useState('')

    useEffect(() => {
        const onKey = e => { if (e.key === 'Escape') onClose() }
        window.addEventListener('keydown', onKey)
        return () => window.removeEventListener('keydown', onKey)
    }, [onClose])

    // Carica clienti dell'avvocato
    useEffect(() => {
        async function caricaClienti() {
            setLoadingClienti(true)
            const { data: { user } } = await supabase.auth.getUser()

            // Recupera anche i clienti dei collaboratori (se sei titolare di studio)
            const { data: profilo } = await supabase
                .from('profiles').select('posti_acquistati').eq('id', user.id).single()

            let avvIds = [user.id]
            if ((profilo?.posti_acquistati ?? 1) > 1) {
                const { data: collabs } = await supabase
                    .from('profiles').select('id').eq('titolare_id', user.id)
                avvIds = [user.id, ...(collabs ?? []).map(c => c.id)]
            }

            const { data } = await supabase
                .from('profiles')
                .select('id, nome, cognome, ragione_sociale, tipo_soggetto, email')
                .eq('role', 'cliente')
                .in('avvocato_id', avvIds)
                .order('cognome', { ascending: true, nullsFirst: false })

            setClienti(data ?? [])
            setLoadingClienti(false)
        }
        caricaClienti()
    }, [])

    function nomeCliente(c) {
        if (!c) return ''
        if (c.tipo_soggetto === 'persona_giuridica') return c.ragione_sociale ?? '—'
        return `${c.nome ?? ''} ${c.cognome ?? ''}`.trim() || '—'
    }

    const clientiFiltrati = clienti.filter(c => {
        if (!cerca.trim()) return true
        const q = cerca.toLowerCase()
        return nomeCliente(c).toLowerCase().includes(q) || (c.email ?? '').toLowerCase().includes(q)
    })

    async function handleCrea() {
        setErrore('')
        if (!clienteSel) return setErrore('Seleziona un cliente')
        if (!titolo.trim()) return setErrore('Il titolo è obbligatorio')

        setCreando(true)
        try {
            const { data: { user } } = await supabase.auth.getUser()
            const { data: ticket, error } = await supabase
                .from('ticket_assistenza')
                .insert({
                    mittente_id: user.id,
                    destinatario_id: clienteSel.id,
                    oggetto: titolo.trim(),
                    mittente_ruolo: 'avvocato',
                    stato: 'aperto',
                    ultimo_mittente: 'avvocato',
                })
                .select()
                .single()
            if (error) throw new Error(error.message)
            onCreato(ticket.id)
        } catch (err) {
            setErrore(err.message)
            setCreando(false)
        }
    }

    return (
        <div
            className="fixed inset-0 z-50 flex items-start justify-center p-4 bg-petrolio/80 backdrop-blur-sm overflow-y-auto"
            onClick={onClose}
        >
            <div
                className="bg-slate border border-white/10 w-full max-w-lg my-8 shadow-2xl"
                onClick={e => e.stopPropagation()}
            >
                <div className="flex items-center justify-between px-5 py-4 border-b border-white/5">
                    <div className="flex items-center gap-2">
                        <Plus size={14} className="text-oro" />
                        <p className="font-body text-sm font-medium text-nebbia">Nuovo ticket a cliente</p>
                    </div>
                    <button onClick={onClose} className="text-nebbia/40 hover:text-nebbia transition-colors">
                        <X size={16} />
                    </button>
                </div>

                <div className="p-5 space-y-4">
                    {/* Cliente — dropdown con cerca */}
                    <div>
                        <label className="block font-body text-xs text-nebbia/50 tracking-widest uppercase mb-2">
                            Cliente *
                        </label>

                        {clienteSel ? (
                            <div className="flex items-center justify-between bg-petrolio border border-oro/30 px-4 py-2.5">
                                <div className="flex items-center gap-2 min-w-0">
                                    {clienteSel.tipo_soggetto === 'persona_giuridica'
                                        ? <Building2 size={13} className="text-oro shrink-0" />
                                        : <User size={13} className="text-oro shrink-0" />
                                    }
                                    <div className="min-w-0">
                                        <p className="font-body text-sm text-nebbia truncate">{nomeCliente(clienteSel)}</p>
                                        <p className="font-body text-xs text-nebbia/40 truncate">{clienteSel.email}</p>
                                    </div>
                                </div>
                                <button
                                    onClick={() => { setClienteSel(null); setCerca(''); setDropdownOpen(true) }}
                                    className="text-nebbia/30 hover:text-red-400 transition-colors shrink-0 ml-2"
                                    title="Rimuovi"
                                >
                                    <X size={14} />
                                </button>
                            </div>
                        ) : (
                            <div className="relative">
                                <Search size={13} className="absolute left-3 top-1/2 -translate-y-1/2 text-nebbia/30 pointer-events-none" />
                                <input
                                    value={cerca}
                                    onChange={e => { setCerca(e.target.value); setDropdownOpen(true) }}
                                    onFocus={() => setDropdownOpen(true)}
                                    placeholder="Cerca cliente per nome o email..."
                                    autoFocus
                                    className="w-full bg-petrolio border border-white/10 text-nebbia font-body text-sm pl-9 pr-4 py-2.5 outline-none focus:border-oro/50 placeholder:text-nebbia/25"
                                />

                                {dropdownOpen && (
                                    <div className="absolute z-10 left-0 right-0 mt-1 bg-slate border border-white/10 max-h-60 overflow-y-auto shadow-xl">
                                        {loadingClienti ? (
                                            <div className="flex justify-center py-6">
                                                <span className="animate-spin w-4 h-4 border-2 border-oro border-t-transparent rounded-full" />
                                            </div>
                                        ) : clientiFiltrati.length === 0 ? (
                                            <p className="font-body text-xs text-nebbia/40 text-center py-6 px-4">
                                                {cerca ? 'Nessun cliente trovato' : 'Nessun cliente disponibile'}
                                            </p>
                                        ) : (
                                            clientiFiltrati.map(c => (
                                                <button
                                                    key={c.id}
                                                    onClick={() => { setClienteSel(c); setDropdownOpen(false); setCerca('') }}
                                                    className="w-full text-left px-4 py-2.5 border-b border-white/5 last:border-0 hover:bg-oro/10 transition-colors flex items-center gap-2"
                                                >
                                                    {c.tipo_soggetto === 'persona_giuridica'
                                                        ? <Building2 size={12} className="text-nebbia/40 shrink-0" />
                                                        : <User size={12} className="text-nebbia/40 shrink-0" />
                                                    }
                                                    <div className="min-w-0">
                                                        <p className="font-body text-sm text-nebbia truncate">{nomeCliente(c)}</p>
                                                        <p className="font-body text-xs text-nebbia/40 truncate">{c.email}</p>
                                                    </div>
                                                </button>
                                            ))
                                        )}
                                    </div>
                                )}
                            </div>
                        )}
                    </div>

                    {/* Titolo */}
                    <div>
                        <label className="block font-body text-xs text-nebbia/50 tracking-widest uppercase mb-2">
                            Titolo / oggetto *
                        </label>
                        <input
                            value={titolo}
                            onChange={e => setTitolo(e.target.value)}
                            onKeyDown={e => { if (e.key === 'Enter' && titolo.trim() && clienteSel && !creando) handleCrea() }}
                            placeholder="Es. Documenti mancanti, Aggiornamento pratica..."
                            className="w-full bg-petrolio border border-white/10 text-nebbia font-body text-sm px-4 py-2.5 outline-none focus:border-oro/50 placeholder:text-nebbia/25"
                        />
                        <p className="font-body text-xs text-nebbia/25 mt-2">
                            Dopo aver creato il ticket potrai scrivere il primo messaggio nella chat.
                        </p>
                    </div>

                    {errore && (
                        <div className="flex items-center gap-2 text-red-400 text-xs font-body p-3 bg-red-900/10 border border-red-500/20">
                            <AlertCircle size={13} /> {errore}
                        </div>
                    )}

                    <div className="flex gap-2 pt-2">
                        <button
                            onClick={onClose}
                            disabled={creando}
                            className="font-body text-sm text-nebbia/60 hover:text-nebbia border border-white/10 px-4 py-2.5 disabled:opacity-40"
                        >
                            Annulla
                        </button>
                        <button
                            onClick={handleCrea}
                            disabled={creando || !clienteSel || !titolo.trim()}
                            className="btn-primary text-sm flex-1 justify-center disabled:opacity-30 disabled:cursor-not-allowed"
                        >
                            {creando
                                ? <span className="animate-spin w-4 h-4 border-2 border-petrolio border-t-transparent rounded-full" />
                                : <><Check size={14} /> Apri ticket</>
                            }
                        </button>
                    </div>
                </div>
            </div>
        </div>
    )
}

// ─────────────────────────────────────────────────────────────
// LISTA TICKET
// ─────────────────────────────────────────────────────────────
// 27-11-2026: la pagina si chiama «Messaggi»: clienti, supporto di Lexum e i messaggi della scheda pubblica.
// ?tab=scheda (o lexum) apre direttamente quella scheda.
const SCHEDE_MESSAGGI = ['clienti', 'lexum', 'scheda']

export function AvvocatoAssistenza() {
    const [parametri] = useSearchParams()
    const [tab, setTab] = useState(SCHEDE_MESSAGGI.includes(parametri.get('tab')) ? parametri.get('tab') : 'clienti')
    const [nuoviScheda, setNuoviScheda] = useState(0)
    // «Richieste di contatto» c'è solo con il pacchetto della scheda (o se ne sono già arrivate)
    const [conPacchetto, setConPacchetto] = useState(false)
    const [meId, setMeId] = useState(null)
    const [ids, setIds] = useState([])           // [meId, ...collaboratoriIds]
    const [ticketClienti, setTicketClienti] = useState([])
    const [ticketLexum, setTicketLexum] = useState([])
    const [loading, setLoading] = useState(true)
    const [search, setSearch] = useState('')
    const [statoF, setStatoF] = useState('')
    const [mostraModalCliente, setMostraModalCliente] = useState(false)
    const navigate = useNavigate()

    useEffect(() => {
        async function init() {
            const { data: { user } } = await supabase.auth.getUser()
            setMeId(user.id)

            const { data: profilo } = await supabase
                .from('profiles').select('posti_acquistati').eq('id', user.id).single()

            let allIds = [user.id]
            if ((profilo?.posti_acquistati ?? 1) > 1) {
                const { data: collabs } = await supabase
                    .from('profiles').select('id').eq('titolare_id', user.id)
                allIds = [user.id, ...(collabs ?? []).map(c => c.id)]
            }
            setIds(allIds)
        }
        init()
    }, [])

    const carica = useCallback(async () => {
        if (!meId || ids.length === 0) return
        setLoading(true)

        // Carica TUTTI i ticket che coinvolgono uno degli avvocati dello studio
        // (sia come mittente che come destinatario)
        const idsCsv = ids.join(',')
        const { data: tuttiTicket } = await supabase
            .from('ticket_assistenza')
            .select(`
                id, oggetto, stato, created_at, updated_at, mittente_ruolo,
                mittente_id, destinatario_id,
                mittente:mittente_id(id, nome, cognome, role),
                destinatario:destinatario_id(id, nome, cognome, role),
                messaggi:messaggi_ticket(id, autore_tipo, created_at)
            `)
            .or(`mittente_id.in.(${idsCsv}),destinatario_id.in.(${idsCsv})`)
            .order('updated_at', { ascending: false })

        // Split: clienti vs Lexum
        // - Lexum = quando uno dei nostri avvocati interagisce con un admin
        //   (sia come mittente verso admin, sia come destinatario di un admin)
        // - Clienti = tutto il resto che coinvolge un cliente
        // 08-10-2026: l'admin si riconosce dall'id (i profili admin non si leggono più)
        const supporto = await idsSupporto()
        const cl = []
        const lx = []
        for (const t of (tuttiTicket ?? [])) {
            const mittRole = supporto.has(t.mittente_id) ? 'admin' : t.mittente?.role
            const destRole = supporto.has(t.destinatario_id) ? 'admin' : t.destinatario?.role
            const idsSet = new Set(ids)

            // Lexum (uscente): avvocato dello studio scrive all'admin
            if (idsSet.has(t.mittente_id) && destRole === 'admin') {
                // Mostro solo i miei ticket Lexum, non quelli dei collaboratori
                if (t.mittente_id === meId) lx.push(t)
                continue
            }

            // Lexum (entrante): admin scrive all'avvocato dello studio
            if (mittRole === 'admin' && idsSet.has(t.destinatario_id)) {
                // Mostro solo i ticket dove sono il destinatario io, non i collaboratori
                if (t.destinatario_id === meId) lx.push(t)
                continue
            }

            // Clienti: l'altra parte è un cliente
            if (mittRole === 'cliente' || destRole === 'cliente') {
                // Per i collaboratori: mostra il nome del cliente come "mittente" visualizzato
                // Riassegno t.mittente al cliente se l'ho aperto io
                const clientePartecipante = mittRole === 'cliente' ? t.mittente : t.destinatario
                cl.push({ ...t, mittente: clientePartecipante })
            }
        }

        setTicketClienti(cl)
        setTicketLexum(lx)
        setLoading(false)
    }, [meId, ids])

    useEffect(() => { carica() }, [carica])

    // Quanti messaggi della scheda pubblica non sono ancora stati visti (se la tabella non c'è ancora, zero)
    useEffect(() => {
        Promise.all([richiesteRicevute().catch(() => []), statoScheda().catch(() => null)]).then(([m, st]) => {
            setNuoviScheda(m.filter(x => !x.letto_il).length)
            const si = !!st?.abbonamento || m.length > 0
            setConPacchetto(si)
            if (!si) setTab(t => (t === 'scheda' ? 'clienti' : t))
        })
    }, [])

    const isLexum = tab === 'lexum'
    const isScheda = tab === 'scheda'
    const source = isLexum ? ticketLexum : ticketClienti

    const rows = source.filter(t => {
        if (statoF && t.stato !== statoF) return false
        if (search) {
            const mittente = t.mittente ? `${t.mittente.nome} ${t.mittente.cognome}` : ''
            if (!`${t.oggetto} ${mittente}`.toLowerCase().includes(search.toLowerCase())) return false
        }
        return true
    })

    const getUltimoAutore = (t) => {
        const msgs = [...(t.messaggi ?? [])].sort((a, b) => new Date(b.created_at) - new Date(a.created_at))
        return msgs[0]?.autore_tipo ?? null
    }
    const nApertiClienti = ticketClienti.filter(t => t.stato === 'aperto' && getUltimoAutore(t) === 'cliente').length
    const nApertiLexum = ticketLexum.filter(t => t.stato === 'aperto' && getUltimoAutore(t) === 'admin').length

    return (
        <div className="space-y-5">
            <PageHeader label="Clienti, supporto e richieste di contatto" title="Messaggi"
                action={isScheda
                    ? <Link to="/scheda-pubblica" className="btn-secondary text-sm flex items-center gap-2">Vai alla scheda pubblica</Link>
                    : isLexum
                    ? <Link to="/assistenza/nuovo" className="btn-primary text-sm flex items-center gap-2">
                        <Plus size={15} /> Nuovo ticket a Lexum
                    </Link>
                    : <button
                        onClick={() => setMostraModalCliente(true)}
                        className="btn-primary text-sm flex items-center gap-2"
                    >
                        <Plus size={15} /> Nuovo ticket a cliente
                    </button>
                }
            />

            <div className="flex gap-0 border-b border-white/8 overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
                {[
                    { id: 'clienti', label: 'Clienti', badge: nApertiClienti },
                    { id: 'lexum', label: 'Supporto', badge: nApertiLexum },
                    ...(conPacchetto ? [{ id: 'scheda', label: 'Richieste di contatto', badge: nuoviScheda }] : []),
                ].map(t => (
                    <button key={t.id} onClick={() => { setTab(t.id); setSearch(''); setStatoF('') }}
                        className={`flex items-center gap-2 px-3 sm:px-5 py-3 whitespace-nowrap shrink-0 font-body text-sm border-b-2 transition-colors ${tab === t.id ? 'border-oro text-oro' : 'border-transparent text-nebbia/40 hover:text-nebbia'}`}>
                        {t.label}
                        {t.badge > 0 && (
                            <span className="w-4 h-4 rounded-full bg-oro/20 text-oro text-[10px] flex items-center justify-center font-medium">
                                {t.badge}
                            </span>
                        )}
                    </button>
                ))}
            </div>

            {isScheda ? <MessaggiScheda onLetti={() => setNuoviScheda(0)} /> : <>
            <div className="flex flex-wrap gap-3">
                <div className="relative flex-1 min-w-44">
                    <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-nebbia/30" />
                    <input placeholder="Cerca oggetto, mittente..." value={search} onChange={e => setSearch(e.target.value)}
                        className="w-full bg-slate border border-white/10 text-nebbia font-body text-sm pl-9 pr-4 py-2.5 outline-none focus:border-oro/50 placeholder:text-nebbia/25" />
                </div>
                <select value={statoF} onChange={e => setStatoF(e.target.value)}
                    className="bg-slate border border-white/10 text-nebbia font-body text-sm px-4 py-2.5 outline-none focus:border-oro/50">
                    <option value="">Tutti gli stati</option>
                    <option value="aperto">Aperto</option>
                    <option value="chiuso">Chiuso</option>
                </select>
                {(search || statoF) && (
                    <button onClick={() => { setSearch(''); setStatoF('') }}
                        className="font-body text-xs text-nebbia/30 hover:text-red-400 transition-colors px-3 py-2.5 border border-white/5 hover:border-red-500/30">
                        Reset
                    </button>
                )}
            </div>

            {loading ? (
                <div className="flex items-center justify-center py-20">
                    <span className="animate-spin w-6 h-6 border-2 border-oro border-t-transparent rounded-full" />
                </div>
            ) : (
                <div className="bg-slate border border-white/5 overflow-x-auto">
                    {rows.length === 0 ? (
                        <div className="py-12 text-center font-body text-sm text-nebbia/30">
                            {source.length === 0 ? 'Nessun ticket' : 'Nessun risultato'}
                        </div>
                    ) : (
                        <table className="w-full">
                            <thead>
                                <tr className="border-b border-white/5">
                                    <th className="px-4 py-3 w-6" />
                                    <th className="px-4 py-3 text-left font-body text-xs font-medium text-nebbia/30 tracking-widest uppercase">Titolo</th>
                                    {!isLexum && <th className="px-4 py-3 text-left font-body text-xs font-medium text-nebbia/30 tracking-widest uppercase">Cliente</th>}
                                    <th className="px-4 py-3 text-left font-body text-xs font-medium text-nebbia/30 tracking-widest uppercase">Aperto il</th>
                                    <th className="px-4 py-3 text-left font-body text-xs font-medium text-nebbia/30 tracking-widest uppercase">Aggiornato</th>
                                    <th className="px-4 py-3 text-left font-body text-xs font-medium text-nebbia/30 tracking-widest uppercase">Stato</th>
                                    <th className="px-4 py-3 w-16" />
                                </tr>
                            </thead>
                            <tbody>
                                {rows.map(t => {
                                    const ultimoAutore = getUltimoAutore(t)
                                    const nonLetto = t.stato === 'aperto' && (isLexum ? ultimoAutore === 'admin' : ultimoAutore === 'cliente')
                                    return (
                                        <tr key={t.id} className="border-b border-white/5 hover:bg-petrolio/40 transition-colors">
                                            <td className="px-4 py-3">
                                                {nonLetto && <span className="inline-block w-1.5 h-1.5 rounded-full bg-oro" />}
                                            </td>
                                            <td className="px-4 py-3 font-body text-sm font-medium text-nebbia">{t.oggetto}</td>
                                            {!isLexum && (
                                                <td className="px-4 py-3 font-body text-sm text-nebbia/60">
                                                    {/* Il nome del cliente porta alla sua scheda */}
                                                    {t.mittente ? (
                                                        <Link to={`/clienti/${t.mittente.id}`} className={LINK_NOME}>
                                                            {`${t.mittente.nome} ${t.mittente.cognome}`}
                                                        </Link>
                                                    ) : '—'}
                                                </td>
                                            )}
                                            <td className="px-4 py-3 font-body text-xs text-nebbia/40 whitespace-nowrap">
                                                {new Date(t.created_at).toLocaleDateString('it-IT')}
                                            </td>
                                            <td className="px-4 py-3 font-body text-xs text-nebbia/30 whitespace-nowrap">
                                                {new Date(t.updated_at).toLocaleDateString('it-IT')}
                                            </td>
                                            <td className="px-4 py-3">
                                                <Badge label={t.stato === 'aperto' ? 'Aperto' : 'Chiuso'} variant={t.stato === 'aperto' ? 'salvia' : 'gray'} />
                                            </td>
                                            <td className="px-4 py-3 text-right">
                                                <Link to={`/assistenza/${t.id}`} className="font-body text-xs text-oro hover:text-oro/70">Apri →</Link>
                                            </td>
                                        </tr>
                                    )
                                })}
                            </tbody>
                        </table>
                    )}
                </div>
            )}
            </>}

            {mostraModalCliente && (
                <ModalNuovoTicketCliente
                    onClose={() => setMostraModalCliente(false)}
                    onCreato={(ticketId) => {
                        setMostraModalCliente(false)
                        navigate(`/assistenza/${ticketId}`)
                    }}
                />
            )}
        </div>
    )
}

// ─────────────────────────────────────────────────────────────
// NUOVO TICKET → Lexum
// (solo titolo: la chat con l'admin si apre subito dopo)
// ─────────────────────────────────────────────────────────────
export function AvvocatoAssistenzaNuovo() {
    const navigate = useNavigate()
    // Oggetto e messaggio già scritti, per esempio da «Richiedi il tuo codice» (src/components/CodiceSconto.jsx)
    const [parametri] = useSearchParams()
    const [titolo, setTitolo] = useState(() => parametri.get('oggetto')?.slice(0, 200) ?? '')
    const [salvando, setSalvando] = useState(false)
    const [errore, setErrore] = useState('')

    async function handleCrea() {
        setErrore('')
        if (!titolo.trim()) return setErrore('Il titolo è obbligatorio')
        setSalvando(true)
        try {
            const { data: { user } } = await supabase.auth.getUser()
            // 08-10-2026: dal database solo l'id del supporto (i profili admin non si leggono)
            const adminId = await idSupporto()

            const { data: ticket, error } = await supabase.from('ticket_assistenza').insert({
                mittente_id: user.id,
                destinatario_id: adminId,
                oggetto: titolo.trim(),
                mittente_ruolo: 'avvocato',
                stato: 'aperto',
                ultimo_mittente: 'avvocato',
            }).select().single()

            if (error) throw new Error(error.message)

            // Apri subito la chat con l'admin per il primo messaggio
            // il messaggio proposto si ritrova già scritto nella chat, da rileggere e inviare
            navigate(`/assistenza/${ticket.id}`, { state: { bozza: parametri.get('messaggio')?.slice(0, 2000) ?? '' } })
        } catch (err) {
            setErrore(err.message)
            setSalvando(false)
        }
    }

    return (
        <div className="space-y-5 max-w-2xl">
            <BackButton to="/assistenza" label="Assistenza" />
            <PageHeader label="Supporto Lexum" title="Nuovo ticket" />
            <div className="bg-slate border border-white/5 p-6 space-y-5">
                <div>
                    <label className="block font-body text-xs text-nebbia/50 tracking-widest uppercase mb-2">Titolo *</label>
                    <input
                        value={titolo}
                        onChange={e => setTitolo(e.target.value)}
                        onKeyDown={e => { if (e.key === 'Enter' && titolo.trim() && !salvando) handleCrea() }}
                        placeholder="Es. Problema con fatturazione, Richiesta funzionalità..."
                        autoFocus
                        className="w-full bg-petrolio border border-white/10 text-nebbia font-body text-sm px-4 py-2.5 outline-none focus:border-oro/50 placeholder:text-nebbia/25"
                    />
                    <p className="font-body text-xs text-nebbia/25 mt-2">
                        Dopo aver creato il ticket potrai scrivere il messaggio nella chat con il supporto.
                    </p>
                </div>

                {errore && (
                    <div className="flex items-center gap-2 text-red-400 text-xs font-body p-3 bg-red-900/10 border border-red-500/20">
                        <AlertCircle size={14} /> {errore}
                    </div>
                )}

                <div className="flex gap-3">
                    <button onClick={() => navigate('/assistenza')} className="btn-secondary text-sm flex-1">
                        Annulla
                    </button>
                    <button
                        onClick={handleCrea}
                        disabled={salvando || !titolo.trim()}
                        className="btn-primary text-sm flex-1 justify-center disabled:opacity-40"
                    >
                        {salvando
                            ? <span className="animate-spin w-4 h-4 border-2 border-petrolio border-t-transparent rounded-full" />
                            : 'Apri ticket'
                        }
                    </button>
                </div>
            </div>
        </div>
    )
}

// ─────────────────────────────────────────────────────────────
// DETTAGLIO TICKET
// ─────────────────────────────────────────────────────────────
export function AvvocatoAssistenzaDettaglio() {
    const { id } = useParams()
    const bottomRef = useRef(null)
    const [meId, setMeId] = useState(null)
    const [ticket, setTicket] = useState(null)
    const [messaggi, setMessaggi] = useState([])
    const [loading, setLoading] = useState(true)
    const [isLexum, setIsLexum] = useState(false)
    const [mittenteSupporto, setMittenteSupporto] = useState(false)
    const location = useLocation()
    const [msg, setMsg] = useState(() => location.state?.bozza ?? '')
    const [inviando, setInviando] = useState(false)
    const [errore, setErrore] = useState('')

    useEffect(() => {
        async function init() {
            const { data: { user } } = await supabase.auth.getUser()
            setMeId(user.id)
            const [{ data: tk }, { data: msgs }, supporto] = await Promise.all([
                supabase.from('ticket_assistenza')
                    .select('*, mittente:mittente_id(nome, cognome, role), destinatario:destinatario_id(nome, cognome, role)')
                    .eq('id', id).single(),
                supabase.from('messaggi_ticket')
                    .select('id, testo, autore_id, autore_tipo, created_at, autore:autore_id(nome, cognome)')
                    .eq('ticket_id', id).order('created_at'),
                idsSupporto(),
            ])
            setTicket(tk)
            setMessaggi(msgs ?? [])
            // È un ticket "Supporto Lexum" solo se una delle due parti è admin
            // (08-10-2026: riconosciuto dall'id, i profili admin non si leggono più)
            setIsLexum(supporto.has(tk?.mittente_id) || supporto.has(tk?.destinatario_id))
            setMittenteSupporto(supporto.has(tk?.mittente_id))
            setLoading(false)
        }
        init()
    }, [id])

    useEffect(() => { bottomRef.current?.scrollIntoView({ behavior: 'smooth' }) }, [messaggi])

    async function handleInvia() {
        if (!msg.trim() || !meId || !ticket) return
        setInviando(true); setErrore('')
        try {
            const { data: nuovoMsg, error } = await supabase.from('messaggi_ticket')
                .insert({ ticket_id: ticket.id, autore_id: meId, autore_tipo: 'avvocato', testo: msg.trim() })
                .select('id, testo, autore_id, autore_tipo, created_at, autore:autore_id(nome, cognome)').single()
            if (error) throw new Error(error.message)
            await supabase.from('ticket_assistenza').update({ ultimo_mittente: 'avvocato' }).eq('id', ticket.id)
            setMessaggi(prev => [...prev, nuovoMsg]); setMsg('')
            segnalaTicketAggiornato()
        } catch (err) { setErrore(err.message) }
        finally { setInviando(false) }
    }

    async function chiudiTicket() {
        await supabase.from('ticket_assistenza').update({ stato: 'chiuso' }).eq('id', ticket.id)
        setTicket(t => ({ ...t, stato: 'chiuso' }))
        segnalaTicketAggiornato()
    }

    async function riapriTicket() {
        await supabase.from('ticket_assistenza').update({ stato: 'aperto' }).eq('id', ticket.id)
        setTicket(t => ({ ...t, stato: 'aperto' }))
        segnalaTicketAggiornato()
    }

    if (loading) return <div className="flex justify-center py-40"><span className="animate-spin w-6 h-6 border-2 border-oro border-t-transparent rounded-full" /></div>
    if (!ticket) return <div className="space-y-5"><BackButton to="/assistenza" label="Assistenza" /><p className="font-body text-sm text-nebbia/40">Ticket non trovato.</p></div>

    // Mostra "Lexum" se il mittente è un admin (alias unificato del supporto)
    const mittente = mittenteSupporto
        ? ALIAS_ADMIN_NOME
        : ticket.mittente
            ? displayNome(ticket.mittente, ticket.mittente_ruolo)
            : 'Sconosciuto'

    return (
        <div className="space-y-5">
            <BackButton to="/assistenza" label="Assistenza" />

            <div className="flex items-start justify-between gap-4 flex-wrap">
                <div>
                    <p className="section-label mb-2">{isLexum ? 'Supporto Lexum' : 'Ticket cliente'} · #{ticket.id.slice(0, 8)}</p>
                    <h1 className="font-display text-3xl font-light text-nebbia">{ticket.oggetto}</h1>
                    <p className="font-body text-xs text-nebbia/30 mt-1">
                        {/* Se l'ha aperto il cliente, il suo nome porta alla sua scheda (mai nei ticket con Lexum) */}
                        {!isLexum && ticket.mittente_ruolo === 'cliente' ? (
                            <Link to={`/clienti/${ticket.mittente_id}`} className={LINK_NOME}>{mittente}</Link>
                        ) : mittente} · {new Date(ticket.created_at).toLocaleDateString('it-IT')}
                    </p>
                </div>
                <div className="flex items-center gap-3 shrink-0">
                    <Badge label={ticket.stato === 'aperto' ? 'Aperto' : 'Chiuso'} variant={ticket.stato === 'aperto' ? 'salvia' : 'gray'} />
                    {ticket.stato === 'aperto' ? (
                        <button onClick={chiudiTicket}
                            className="flex items-center gap-1.5 font-body text-xs text-nebbia/60 hover:text-salvia border border-white/15 hover:border-salvia/30 px-3 py-1.5 transition-colors">
                            <Check size={12} /> Chiudi ticket
                        </button>
                    ) : (
                        <button onClick={riapriTicket}
                            className="flex items-center gap-1.5 font-body text-xs text-oro hover:text-oro/80 border border-oro/30 hover:border-oro/50 px-3 py-1.5 transition-colors">
                            Riapri
                        </button>
                    )}
                </div>
            </div>

            <div className="bg-slate border border-white/5 p-5 space-y-4 min-h-48 max-h-[500px] overflow-y-auto">
                <p className="section-label mb-2">Conversazione</p>
                {messaggi.length === 0 ? (
                    <p className="font-body text-sm text-nebbia/30 italic">Nessun messaggio</p>
                ) : messaggi.map(m => {
                    const isMio = m.autore_tipo === 'avvocato'
                    const nomeAutore = m.autore_tipo === 'admin'
                        ? ALIAS_ADMIN_NOME
                        : (m.autore ? `${m.autore.nome} ${m.autore.cognome}` : m.autore_tipo)
                    return (
                        <div key={m.id} className={`flex ${isMio ? 'justify-end' : 'justify-start'}`}>
                            <div className={`max-w-[75%] p-3 space-y-1 ${isMio ? 'bg-oro/15 border border-oro/20' : 'bg-petrolio/60 border border-white/8'}`}>
                                <p className={`font-body text-[10px] font-medium ${isMio ? 'text-oro/60' : 'text-nebbia/40'}`}>
                                    {m.autore_tipo === 'cliente' && m.autore_id
                                        ? <Link to={`/clienti/${m.autore_id}`} className={LINK_NOME}>{nomeAutore}</Link>
                                        : nomeAutore}
                                </p>
                                <p className="font-body text-sm text-nebbia leading-relaxed whitespace-pre-wrap">{m.testo}</p>
                                <p className="font-body text-[10px] text-nebbia/25">
                                    {new Date(m.created_at).toLocaleString('it-IT', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' })}
                                </p>
                            </div>
                        </div>
                    )
                })}
                <div ref={bottomRef} />
            </div>

            {ticket.stato === 'aperto' ? (
                <div className="space-y-2">
                    {errore && <div className="flex items-center gap-2 text-red-400 text-xs font-body p-3 bg-red-900/10 border border-red-500/20"><AlertCircle size={14} /> {errore}</div>}
                    <div className="flex gap-3">
                        <textarea rows={2} value={msg} onChange={e => setMsg(e.target.value)} placeholder="Scrivi un messaggio..."
                            onKeyDown={e => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); handleInvia() } }}
                            className="flex-1 bg-slate border border-white/10 text-nebbia font-body text-sm px-4 py-3 outline-none focus:border-oro/50 resize-none placeholder:text-nebbia/25" />
                        <button onClick={handleInvia} disabled={inviando || !msg.trim()} className="btn-primary text-sm self-end px-4 py-3 disabled:opacity-40">
                            {inviando ? <span className="animate-spin w-4 h-4 border-2 border-petrolio border-t-transparent rounded-full" /> : <Send size={15} />}
                        </button>
                    </div>
                    <p className="font-body text-[10px] text-nebbia/20">Invio con Enter · A capo con Shift+Enter</p>
                </div>
            ) : (
                <div className="bg-petrolio/40 border border-white/5 p-4">
                    <p className="font-body text-sm text-nebbia/30 text-center">Ticket chiuso. Usa il pulsante in alto per riaprirlo.</p>
                </div>
            )}
        </div>
    )
}