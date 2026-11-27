// src/components/scheda/MessaggiScheda.jsx
//
// I messaggi arrivati col pulsante «Scrivi» della scheda pubblica (27-11-2026). Arrivano anche per email;
// qui restano in elenco. Quelli mai visti hanno il pallino: aprendo l'elenco risultano letti.
// Si risponde per email (il cliente ha lasciato la sua), come per qualunque richiesta di contatto.

import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { Mail, Phone, Reply, Search, Inbox } from 'lucide-react'
import { richiesteRicevute, segnaMessaggiLetti } from '@/lib/schedaProfessionista'

function quando(data) {
    return new Date(data).toLocaleString('it-IT', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' })
}

export default function MessaggiScheda({ onLetti, linkScheda = '/scheda-pubblica' }) {
    const [messaggi, setMessaggi] = useState(null)
    const [nuovi, setNuovi] = useState(new Set())
    const [cerca, setCerca] = useState('')

    useEffect(() => {
        let attivo = true
        richiesteRicevute()
            .then(async elenco => {
                if (!attivo) return
                setMessaggi(elenco)
                // il pallino resta su questa visita; dalla prossima sono letti
                const daLeggere = elenco.filter(m => !m.letto_il).map(m => m.id)
                setNuovi(new Set(daLeggere))
                if (daLeggere.length) {
                    await segnaMessaggiLetti().catch(() => { })
                    onLetti?.()
                }
            })
            .catch(() => attivo && setMessaggi([]))
        return () => { attivo = false }
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [])

    if (messaggi === null) {
        return <div className="flex items-center justify-center py-20"><span className="animate-spin w-6 h-6 border-2 border-oro border-t-transparent rounded-full" /></div>
    }

    const q = cerca.trim().toLowerCase()
    const righe = q ? messaggi.filter(m => `${m.nome} ${m.cognome ?? ''} ${m.email} ${m.telefono ?? ''} ${m.messaggio}`.toLowerCase().includes(q)) : messaggi

    if (messaggi.length === 0) {
        return (
            <div className="bg-slate border border-white/5 py-12 px-6 text-center space-y-2">
                <Inbox size={26} className="mx-auto text-nebbia/20" />
                <p className="font-body text-sm text-nebbia/50">Ancora nessuna richiesta di contatto.</p>
                <p className="font-body text-xs text-nebbia/35">Quando un cliente ti scrive dalla tua scheda in «Trova il tuo professionista», la richiesta ti arriva per email e la ritrovi qui.
                    {linkScheda && <>{' '}<Link to={linkScheda} className="text-oro hover:text-oro/75">Vai alla scheda pubblica →</Link></>}
                </p>
            </div>
        )
    }

    return (
        <div className="space-y-3">
            <p className="font-body text-xs text-nebbia/45">Le persone che ti hanno scritto dalla tua scheda in «Trova il tuo professionista». Ogni richiesta ti arriva anche per email: rispondi direttamente al cliente.</p>
            <div className="relative">
                <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-nebbia/30" />
                <input placeholder="Cerca nome, email o testo..." value={cerca} onChange={e => setCerca(e.target.value)}
                    className="w-full bg-slate border border-white/10 text-nebbia font-body text-sm pl-9 pr-4 py-2.5 outline-none focus:border-oro/50 placeholder:text-nebbia/25" />
            </div>
            <ul className="bg-slate border border-white/5 divide-y divide-white/5">
                {righe.length === 0 && <li className="py-10 text-center font-body text-sm text-nebbia/30">Nessun risultato</li>}
                {righe.map(m => (
                    <li key={m.id} className="p-4 sm:p-5 space-y-2">
                        <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                            {nuovi.has(m.id) && <span className="inline-block w-1.5 h-1.5 rounded-full bg-oro" title="Nuovo" />}
                            <p className="font-body text-sm font-medium text-nebbia">{[m.nome, m.cognome].filter(Boolean).join(' ')}</p>
                            <a href={`mailto:${m.email}`} className="font-body text-xs text-oro hover:text-oro/75 inline-flex items-center gap-1 break-all"><Mail size={11} /> {m.email}</a>
                            {m.telefono && <a href={`tel:${m.telefono.replace(/\s+/g, '')}`} className="font-body text-xs text-nebbia/55 hover:text-nebbia inline-flex items-center gap-1"><Phone size={11} /> {m.telefono}</a>}
                            <span className="font-body text-[11px] text-nebbia/30 ml-auto whitespace-nowrap">{quando(m.creato_il)}</span>
                        </div>
                        <p className="font-body text-sm text-nebbia/65 leading-relaxed whitespace-pre-line">{m.messaggio}</p>
                        <a href={`mailto:${m.email}?subject=${encodeURIComponent('La tua richiesta su Lexum')}`}
                            className="inline-flex items-center gap-1.5 font-body text-xs text-oro hover:text-oro/75">
                            <Reply size={12} /> Rispondi per email
                        </a>
                    </li>
                ))}
            </ul>
        </div>
    )
}
