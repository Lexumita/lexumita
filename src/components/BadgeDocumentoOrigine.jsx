// src/components/BadgeDocumentoOrigine.jsx
//
// 07-10-2026: sotto una risposta di Lex salvata, il documento da cui è nata.
//   presente    → link al documento nell'archivio
//   eliminato   → «Documento eliminato» (il collegamento c'era ma il documento non c'è più)
//   non_salvato → nome del documento, non salvato nell'archivio
// 11-12-2026: una risposta nata da più file (fino a 5) ha un badge per file, nell'ordine della domanda. Il primo segue
// la colonna archivio_documento_id; per gli altri si chiede all'archivio quali documenti chi guarda vede ancora (una
// lettura sola, con le sue regole): finché non risponde il file si mostra col nome, senza collegamento.
import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { FileText } from 'lucide-react'
import { useAuth } from '@/context/AuthContext'
import { supabase } from '@/lib/supabase'
import { rottaArchivio } from '@/lib/archivio'
import { statoDocumentoOrigine, statiDocumentiOrigine, idDaControllare } from '@/lib/documentoOrigine'

const NESSUNO = new Map()

// Map id → titolo dei documenti d'archivio (fra quelli chiesti) che l'utente vede; undefined finché non risponde
function useDocumentiVisibili(ids) {
    const chiave = ids.join(',')
    const [visibili, setVisibili] = useState(() => (chiave ? undefined : NESSUNO))
    useEffect(() => {
        if (!chiave) return
        let fermo = false
        setVisibili(undefined)
        supabase.from('archivio_documenti').select('id, titolo').in('id', chiave.split(','))
            .then(({ data, error }) => {
                if (fermo) return
                // senza risposta i file restano col nome, senza collegamento
                if (error) return
                setVisibili(new Map((data ?? []).map(d => [d.id, d.titolo])))
            })
        return () => { fermo = true }
    }, [chiave])
    return visibili
}

function Badge({ s, archivio }) {
    const nome = s.nome || 'Documento'

    if (s.stato === 'presente') {
        return (
            <Link
                to={`${archivio}/${s.id}`}
                onClick={e => e.stopPropagation()}
                title={`Apri «${nome}» nell'archivio`}
                className="flex items-center gap-1 font-body text-salvia/80 hover:text-oro border border-salvia/20 hover:border-oro/40 px-2 py-0.5 transition-colors min-w-0 max-w-[260px]">
                <FileText size={11} className="shrink-0" />
                <span className="truncate">{nome}</span>
            </Link>
        )
    }
    if (s.stato === 'eliminato') {
        return (
            <span
                title={`La risposta è nata da «${nome}», poi eliminato dall'archivio`}
                className="flex items-center gap-1 font-body text-nebbia/35 italic border border-white/10 px-2 py-0.5 min-w-0 max-w-[260px]">
                <FileText size={11} className="shrink-0" />
                <span className="truncate">Documento eliminato</span>
            </span>
        )
    }
    if (s.stato === 'in_controllo') {
        return (
            <span className="flex items-center gap-1 font-body text-nebbia/45 border border-white/10 px-2 py-0.5 min-w-0 max-w-[260px]">
                <FileText size={11} className="shrink-0" />
                <span className="truncate">{nome}</span>
            </span>
        )
    }
    return (
        <span
            title="La risposta è nata da questo documento, che non è stato salvato nell'archivio"
            className="flex items-center gap-1 font-body text-nebbia/45 border border-white/10 px-2 py-0.5 min-w-0 max-w-[260px]">
            <FileText size={11} className="shrink-0" />
            <span className="truncate">{nome}</span>
            <span className="shrink-0 text-nebbia/30">· non salvato nell'archivio</span>
        </span>
    )
}

export default function BadgeDocumentoOrigine({ ricerca }) {
    const { profile } = useAuth()
    const archivio = rottaArchivio(profile?.role)
    const visibili = useDocumentiVisibili(idDaControllare(ricerca))
    const stati = statiDocumentiOrigine(ricerca, visibili)

    if (stati) {
        return (
            <span className="flex flex-wrap items-center gap-2 min-w-0">
                {stati.map((s, i) => <Badge key={i} s={s} archivio={archivio} />)}
            </span>
        )
    }
    const s = statoDocumentoOrigine(ricerca)
    if (!s) return null
    return <Badge s={s} archivio={archivio} />
}
