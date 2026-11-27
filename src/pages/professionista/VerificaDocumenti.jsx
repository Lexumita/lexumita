// src/pages/professionista/VerificaDocumenti.jsx
//
// La verifica dei documenti dall'area di avvocati e commercialisti (27-11-2026). Fino a oggi c'era solo
// /verifica, riservata al ruolo user: chi aveva già un piano senza aver mai mandato i documenti non poteva
// caricarli, e senza verifica non compare in «Trova il tuo professionista». Stessi file e stessa cartella
// della verifica degli utenti (verification-docs/<id>/<chiave>.<estensione>), stesso stato «pending»:
// l'admin li trova in «Da verificare» come sempre. Niente scelta della professione e niente prova gratuita.

import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { CheckCircle, Clock, XCircle, Loader2, Send, BadgeCheck } from 'lucide-react'
import { PageHeader } from '@/components/shared'
import { useAuth } from '@/context/AuthContext'
import { supabase } from '@/lib/supabase'
import { PROFILI, RigaDocumento } from '@/pages/user/Verifica'

export default function VerificaDocumenti() {
    const { profile, refreshProfile } = useAuth()
    const professione = profile?.role === 'commercialista' ? 'commercialista' : 'avvocato'
    // Servono documento d'identità e iscrizione all'albo; la laurea (commercialisti) resta facoltativa
    const documenti = (PROFILI[professione] ?? PROFILI.avvocato).documenti
    const obbligatori = documenti.filter(d => d.key !== 'laurea')

    const [caricati, setCaricati] = useState({})
    const [letti, setLetti] = useState(false)
    const [nuovi, setNuovi] = useState(false)
    const [inCarico, setInCarico] = useState(null)
    const [invio, setInvio] = useState(false)
    const [errore, setErrore] = useState('')
    const [inviato, setInviato] = useState(false)

    useEffect(() => {
        if (!profile?.id) return
        supabase.storage.from('verification-docs').list(profile.id, { sortBy: { column: 'updated_at', order: 'asc' } })
            .then(({ data }) => {
                const presenti = {}
                for (const f of data ?? []) presenti[f.name.split('.')[0]] = { name: f.name, size: f.metadata?.size }
                setCaricati(presenti)
                setLetti(true)
            })
    }, [profile?.id])

    const stato = profile?.verification_status ?? 'none'
    const completi = obbligatori.every(d => caricati[d.key])
    // Si manda quando i documenti obbligatori ci sono e c'è qualcosa di nuovo da guardare
    const puoInviare = letti && completi && !inCarico && !invio && (nuovi || stato === 'none' || stato === 'rejected')

    async function carica(chiave, file) {
        if (file.size > 10 * 1024 * 1024) { setErrore('File troppo grande: al massimo 10 MB.'); return }
        setErrore('')
        setInCarico(chiave)
        try {
            const estensione = file.name.split('.').pop()
            const { error } = await supabase.storage.from('verification-docs')
                .upload(`${profile.id}/${chiave}.${estensione}`, file, { upsert: true })
            if (error) throw new Error(`Caricamento non riuscito: ${error.message}`)
            setCaricati(c => ({ ...c, [chiave]: { name: file.name, size: file.size } }))
            setNuovi(true)
        } catch (err) {
            setErrore(err.message)
        }
        setInCarico(null)
    }

    async function invia() {
        if (!puoInviare) return
        setInvio(true)
        setErrore('')
        try {
            const { error } = await supabase.from('profiles').update({ verification_status: 'pending' }).eq('id', profile.id)
            if (error) throw new Error(error.message)
            await refreshProfile?.()
            setNuovi(false)
            setInviato(true)
        } catch (err) {
            setErrore(err.message)
        }
        setInvio(false)
    }

    return (
        <div className="space-y-5 max-w-3xl">
            <PageHeader label="Profilo" title="Verifica dei documenti"
                subtitle="Documento d'identità e iscrizione all'albo. Dopo il controllo sulla tua scheda pubblica compare «Verificato»." />

            {/* Dove siamo */}
            {stato === 'approved' ? (
                <div className="flex items-start gap-3 p-4 bg-salvia/5 border border-salvia/25">
                    <BadgeCheck size={18} className="text-salvia shrink-0 mt-0.5" />
                    <div className="space-y-1">
                        <p className="font-body text-sm text-salvia">Documenti verificati</p>
                        <p className="font-body text-xs text-nebbia/55">Identità e iscrizione all'albo sono a posto. Se cambiano, puoi caricare qui i documenti nuovi.</p>
                    </div>
                </div>
            ) : (stato === 'pending' && !nuovi) || inviato ? (
                <div className="flex items-start gap-3 p-4 bg-amber-900/10 border border-amber-500/25">
                    <Clock size={18} className="text-amber-400 shrink-0 mt-0.5" />
                    <div className="space-y-1">
                        <p className="font-body text-sm text-amber-400">Documenti ricevuti, in verifica</p>
                        <p className="font-body text-xs text-nebbia/55">Li controlliamo entro 24-48 ore e ti avvisiamo per email. Intanto puoi compilare la scheda pubblica.</p>
                    </div>
                </div>
            ) : stato === 'rejected' ? (
                <div className="flex items-start gap-3 p-4 bg-red-900/10 border border-red-500/25">
                    <XCircle size={18} className="text-red-400 shrink-0 mt-0.5" />
                    <div className="space-y-1">
                        <p className="font-body text-sm text-red-400">I documenti non sono stati approvati</p>
                        {profile?.verification_note && <p className="font-body text-xs text-nebbia/65">Motivo: {profile.verification_note}</p>}
                        <p className="font-body text-xs text-nebbia/50">Carica di nuovo quelli giusti e mandali per la verifica.</p>
                    </div>
                </div>
            ) : null}

            <div className="bg-slate border border-white/5 p-5 sm:p-6 space-y-3">
                <p className="section-label">I documenti</p>
                {!letti ? (
                    <p className="flex items-center gap-2 font-body text-sm text-nebbia/40"><Loader2 size={14} className="animate-spin" /> Controllo i documenti già caricati…</p>
                ) : documenti.map((doc, i) => (
                    <RigaDocumento key={doc.key} numero={i + 1} doc={doc} file={caricati[doc.key]} inCarico={inCarico === doc.key} onFile={carica} />
                ))}
                <p className="font-body text-[11px] text-nebbia/30">PDF, JPG o PNG, al massimo 10 MB ciascuno. Li vede solo chi li controlla.</p>

                {errore && <p className="font-body text-xs text-red-400 p-3 bg-red-900/10 border border-red-500/20">{errore}</p>}

                {stato !== 'approved' || nuovi ? (
                    <div className="flex flex-wrap items-center gap-3 pt-2">
                        <button type="button" onClick={invia} disabled={!puoInviare} className="btn-primary text-sm flex items-center gap-2 disabled:opacity-40">
                            {invio ? <Loader2 size={14} className="animate-spin" /> : <Send size={14} />} Manda per la verifica
                        </button>
                        {letti && !completi && <span className="font-body text-xs text-nebbia/40">Servono documento d'identità e iscrizione all'albo.</span>}
                        {inviato && <span className="font-body text-xs text-salvia flex items-center gap-1.5"><CheckCircle size={13} /> Mandati.</span>}
                    </div>
                ) : null}
            </div>

            <Link to="/scheda-pubblica" className="inline-flex items-center gap-1.5 font-body text-xs text-oro hover:text-oro/75">
                ← Torna alla scheda pubblica
            </Link>
        </div>
    )
}
