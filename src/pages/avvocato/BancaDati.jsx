// src/pages/avvocato/BancaDati.jsx
// Pagina "Banca dati" — 4 tab primari: Italiana | UE | Sentenze | Prassi
// Salvataggio in pratica tramite popover inline (no pannello laterale)

import { useState, useEffect, useRef, Fragment } from 'react'
import { useNavigate, Link } from 'react-router-dom'
import { supabase } from '@/lib/supabase'
import { campiDocumentoOrigine, origineDaDocumenti, MAX_DOCUMENTI_PER_DOMANDA } from '@/lib/documentoOrigine'
import { notaLimite, senzaNotaLimite, serveConsiglioAllegati, CONSIGLIO_ALLEGATI } from '@/lib/notaLimite'
import { escapeHtml } from '@/lib/escapeHtml'
import { sanitizzaErrore } from '@/lib/sanitizzaErrore'
import { useAuth } from '@/context/AuthContext'
import { PageHeader } from '@/components/shared'
import AggiungiAEtichetta from '@/components/AggiungiAEtichetta'
import DocumentoLex from '@/components/DocumentoLex'
import { rottaSentenza } from '@/lib/rotte'
import PacchettoLampo, {
    salvaRicercaInSospeso, prendiRicercaInSospeso, leggiEsitoLampo, leggiSaldoCrediti,
} from '@/components/PacchettoLampo'
import ScegliDaArchivio from '@/components/ScegliDaArchivio'
import {
    titolareDi, rottaArchivio, rottaAcquisti, leggiSpazioArchivio, leggiCategorieArchivio,
    motivoBloccoArchivio, salvaInArchivio,
} from '@/lib/archivio'
import {
    Search, Sparkles, ChevronRight, ChevronLeft,
    BookOpen, AlertCircle, ArrowRight, X, Save,
    FileText, Plus, Eye, Flag, Globe, Clock,
    Scale, Filter, Landmark, Calendar, Building2, ScrollText, FileDown, Loader2, Zap,
    FolderOpen, Upload, Check,
} from 'lucide-react'
import React from 'react'
import ReactMarkdown from 'react-markdown'
import { segnalaCreditiCambiati } from '@/hooks/useCreditiDisponibili'

// Un messaggio completato non cambia mai: senza memo, OGNI chunk dello
// streaming ri-analizzava l'INTERA conversazione (costo quadratico — con le
// risposte lunghe la pagina si impastava proprio nel momento peggiore).
const MarkdownMemo = React.memo(function MarkdownMemo({ components, children }) {
    return <ReactMarkdown components={components}>{children}</ReactMarkdown>
})

// ═══════════════════════════════════════════════════════════════
// CONFIG (norme italiane / UE)
// ═══════════════════════════════════════════════════════════════
const CONFIG_IT = {
    key: 'it',
    tabella: 'norme',
    rpcStats: 'get_stats_per_codice',
    tabellaLabel: 'codici_norme',
    lexAbilitato: true,
    campiRicerca: ['articolo', 'rubrica', 'testo'],
    placeholderGlobale: 'Cerca in tutti i codici per articolo, rubrica o testo...',
    placeholderCategoria: 'Cerca per numero articolo, rubrica o testo...',
}

const CONFIG_UE = {
    key: 'ue',
    tabella: 'norme_ue',
    rpcStats: 'get_stats_per_categoria_ue',
    tabellaLabel: 'codici_norme_ue',
    lexAbilitato: false,
    campiRicerca: ['articolo', 'rubrica', 'testo', 'celex', 'titolo_doc'],
    placeholderGlobale: 'Cerca in tutte le norme UE per articolo, rubrica, testo o celex...',
    placeholderCategoria: 'Cerca per articolo, rubrica, testo o documento...',
}

// ═══════════════════════════════════════════════════════════════
// LOG RICERCHE
// Prima di questa funzione la barra di ricerca non lasciava traccia e le
// segnalazioni dei clienti («non trovo la legge X») si ricostruivano per
// ipotesi. Le righe con risultati=0 sono la lista delle fonti mancanti.
// Fire-and-forget: se il log fallisce, la ricerca per l'utente è andata lo stesso.
// ═══════════════════════════════════════════════════════════════
async function logRicercaBancaDati({ query, ambito, codice = null, risultati = null }) {
    try {
        const { data: { user } } = await supabase.auth.getUser()
        if (!user) return
        await supabase.from('ricerche_bancadati').insert({
            user_id: user.id, query: String(query).slice(0, 300), ambito, codice, risultati,
        })
    } catch { /* mai bloccante */ }
}

// ═══════════════════════════════════════════════════════════════
// HOOK CREDITI
// ═══════════════════════════════════════════════════════════════
function useCreditiAI() {
    const [crediti, setCrediti] = useState(null)

    async function caricaCrediti() {
        const { data: { user } } = await supabase.auth.getUser()
        if (!user) return

        const { data } = await supabase
            .from('crediti_ai')
            .select('crediti_totali, crediti_usati, periodo_fine, tipo')
            .eq('user_id', user.id)

        if (!data || data.length === 0) {
            setCrediti(0)
            return
        }

        const now = new Date()
        const totale = data.reduce((acc, row) => {
            const residui = row.crediti_totali - row.crediti_usati
            const scaduto = row.periodo_fine && new Date(row.periodo_fine) < now
            return acc + (residui > 0 && !scaduto ? residui : 0)
        }, 0)

        setCrediti(totale)
    }

    useEffect(() => {
        caricaCrediti()
        function onFocus() { caricaCrediti() }
        window.addEventListener('focus', onFocus)
        return () => window.removeEventListener('focus', onFocus)
    }, [])

    // 29-10-2026: quando Lex scala un credito, anche il contatore in alto si rilegge (prima restava indietro
    // fino al cambio di pagina)
    useEffect(() => {
        if (crediti !== null) segnalaCreditiCambiati()
    }, [crediti])

    return { crediti, setCrediti, refreshCrediti: caricaCrediti }
}

const FASI_LABEL = {
    analisi: 'Analizzo la richiesta',
    instradamento: 'Individuo le fonti da consultare',
    norme_core: 'Consulto i codici',
    norme_archivio: 'Cerco tra leggi e decreti',
    giurisprudenza: 'Confronto la giurisprudenza',
    prassi: 'Verifico la prassi amministrativa',
    norme_ue: 'Esamino la normativa UE',
    ragionamento: 'Ragiono sul caso',
    sintesi: 'Compongo la risposta',
}

// ═══════════════════════════════════════════════════════════════
// LEX ANIMAZIONE — invariato
// ═══════════════════════════════════════════════════════════════
function LexAnimazione({ faseAttiva }) {

    const abbellisci = (s) =>
        String(s).replace(/_/g, ' ').replace(/^\w/, c => c.toUpperCase())

    const testoVisibile = faseAttiva
        ? (FASI_LABEL[faseAttiva] ?? abbellisci(faseAttiva))
        : 'Lex sta consultando le fonti'

    return (
        <div className="px-3 py-4 max-w-[600px] mx-auto">
            <style>{`
            .lex-stage {
                position: relative;
                width: 100%;
                aspect-ratio: 16 / 7;
                margin: 0 auto;
            }
                .lex-stage svg { width: 100%; height: 100%; display: block; }

                .lex-ray {
                    animation: lexRayCycle 27s ease-in-out infinite;
                }
                @keyframes lexRayCycle {
                    0%   { transform: translateX(-30px); opacity: 0; }
                    3%   { opacity: 0.8; }
                    8%   { transform: translateX(85px); opacity: 0.9; }
                    12%  { transform: translateX(85px); opacity: 1; }
                    16%  { transform: translateX(85px); opacity: 0; }
                    33%  { transform: translateX(85px); opacity: 0; }
                    34%  { transform: translateX(-30px); opacity: 0; }
                    37%  { opacity: 0.8; }
                    42%  { transform: translateX(180px); opacity: 0.9; }
                    46%  { transform: translateX(180px); opacity: 1; }
                    50%  { transform: translateX(180px); opacity: 0; }
                    66%  { transform: translateX(180px); opacity: 0; }
                    67%  { transform: translateX(-30px); opacity: 0; }
                    70%  { opacity: 0.8; }
                    78%  { transform: translateX(290px); opacity: 0.9; }
                    82%  { transform: translateX(290px); opacity: 1; }
                    86%  { transform: translateX(290px); opacity: 0; }
                    100% { transform: translateX(290px); opacity: 0; }
                }

                .lex-book-a {
                    animation: lexBookGlowA 27s ease-in-out infinite;
                }
                @keyframes lexBookGlowA {
                    0%, 8% { fill: #243447; stroke: rgba(201, 164, 92, 0.2); stroke-width: 1; transform: translateY(0); }
                    12% { fill: rgba(201, 164, 92, 0.25); stroke: #C9A45C; stroke-width: 1.5; transform: translateY(0); }
                    16% { fill: rgba(201, 164, 92, 0.15); stroke: rgba(201, 164, 92, 0.4); stroke-width: 1; transform: translateY(8px); }
                    24% { fill: rgba(201, 164, 92, 0.05); stroke: rgba(201, 164, 92, 0.3); stroke-width: 1; transform: translateY(8px); }
                    32%, 100% { fill: #243447; stroke: rgba(201, 164, 92, 0.2); stroke-width: 1; transform: translateY(0); }
                }

                .lex-book-b {
                    animation: lexBookGlowB 27s ease-in-out infinite;
                }
                @keyframes lexBookGlowB {
                    0%, 41% { fill: #243447; stroke: rgba(201, 164, 92, 0.2); stroke-width: 1; transform: translateY(0); }
                    46% { fill: rgba(201, 164, 92, 0.25); stroke: #C9A45C; stroke-width: 1.5; transform: translateY(0); }
                    50% { fill: rgba(201, 164, 92, 0.15); stroke: rgba(201, 164, 92, 0.4); stroke-width: 1; transform: translateY(8px); }
                    58% { fill: rgba(201, 164, 92, 0.05); stroke: rgba(201, 164, 92, 0.3); stroke-width: 1; transform: translateY(8px); }
                    66%, 100% { fill: #243447; stroke: rgba(201, 164, 92, 0.2); stroke-width: 1; transform: translateY(0); }
                }

                .lex-book-c {
                    animation: lexBookGlowC 27s ease-in-out infinite;
                }
                @keyframes lexBookGlowC {
                    0%, 75% { fill: #243447; stroke: rgba(201, 164, 92, 0.2); stroke-width: 1; transform: translateY(0); }
                    82% { fill: rgba(201, 164, 92, 0.25); stroke: #C9A45C; stroke-width: 1.5; transform: translateY(0); }
                    86% { fill: rgba(201, 164, 92, 0.15); stroke: rgba(201, 164, 92, 0.4); stroke-width: 1; transform: translateY(8px); }
                    94% { fill: rgba(201, 164, 92, 0.05); stroke: rgba(201, 164, 92, 0.3); stroke-width: 1; transform: translateY(8px); }
                    100% { fill: #243447; stroke: rgba(201, 164, 92, 0.2); stroke-width: 1; transform: translateY(0); }
                }

                .lex-open-a { opacity: 0; transform-origin: center; animation: lexOpenA 27s ease-in-out infinite; }
                @keyframes lexOpenA {
                    0%, 16% { opacity: 0; transform: translateY(20px) scale(0.7); }
                    20% { opacity: 1; transform: translateY(0) scale(1); }
                    28% { opacity: 1; transform: translateY(0) scale(1); }
                    32% { opacity: 0; transform: translateY(-10px) scale(0.95); }
                    100% { opacity: 0; transform: translateY(-10px) scale(0.95); }
                }
                .lex-open-b { opacity: 0; transform-origin: center; animation: lexOpenB 27s ease-in-out infinite; }
                @keyframes lexOpenB {
                    0%, 50% { opacity: 0; transform: translateY(20px) scale(0.7); }
                    54% { opacity: 1; transform: translateY(0) scale(1); }
                    62% { opacity: 1; transform: translateY(0) scale(1); }
                    66% { opacity: 0; transform: translateY(-10px) scale(0.95); }
                    100% { opacity: 0; transform: translateY(-10px) scale(0.95); }
                }
                .lex-open-c { opacity: 0; transform-origin: center; animation: lexOpenC 27s ease-in-out infinite; }
                @keyframes lexOpenC {
                    0%, 86% { opacity: 0; transform: translateY(20px) scale(0.7); }
                    90% { opacity: 1; transform: translateY(0) scale(1); }
                    97% { opacity: 1; transform: translateY(0) scale(1); }
                    100% { opacity: 0; transform: translateY(-10px) scale(0.95); }
                }

                .lex-particle-a { opacity: 0; animation: lexParticleA 27s ease-in-out infinite; }
                @keyframes lexParticleA {
                    0%, 22% { opacity: 0; transform: translateY(0); }
                    24% { opacity: 1; transform: translateY(-5px); }
                    30% { opacity: 0.6; transform: translateY(-25px); }
                    33%, 100% { opacity: 0; transform: translateY(-35px); }
                }
                .lex-particle-b { opacity: 0; animation: lexParticleB 27s ease-in-out infinite; }
                @keyframes lexParticleB {
                    0%, 56% { opacity: 0; transform: translateY(0); }
                    58% { opacity: 1; transform: translateY(-5px); }
                    64% { opacity: 0.6; transform: translateY(-25px); }
                    67%, 100% { opacity: 0; transform: translateY(-35px); }
                }
                .lex-particle-c { opacity: 0; animation: lexParticleC 27s ease-in-out infinite; }
                @keyframes lexParticleC {
                    0%, 92% { opacity: 0; transform: translateY(0); }
                    94% { opacity: 1; transform: translateY(-5px); }
                    99% { opacity: 0.6; transform: translateY(-25px); }
                    100% { opacity: 0; transform: translateY(-35px); }
                }

                .lex-fade-text { animation: lexFadeIn 0.6s ease-out; }
                @keyframes lexFadeIn {
                    0%   { opacity: 0; transform: translateY(4px); }
                    100% { opacity: 1; transform: translateY(0); }
                }

                .lex-dots-container { display: inline-flex; gap: 3px; margin-left: 6px; align-items: center; }
                .lex-dot {
                    display: inline-block;
                    width: 3px;
                    height: 3px;
                    border-radius: 50%;
                    background: #C9A45C;
                    opacity: 0.4;
                    animation: lexDotPulse 1.4s ease-in-out infinite;
                }
                .lex-dot:nth-child(1) { animation-delay: 0s; }
                .lex-dot:nth-child(2) { animation-delay: 0.2s; }
                .lex-dot:nth-child(3) { animation-delay: 0.4s; }
                @keyframes lexDotPulse {
                    0%, 100% { opacity: 0.3; transform: scale(1); }
                    50% { opacity: 1; transform: scale(1.3); }
                }
            `}</style>

            <div className="lex-stage">
                <svg viewBox="62 27 416 185" xmlns="http://www.w3.org/2000/svg" role="img">
                    <title>Lex sta cercando</title>
                    <line x1="60" y1="172" x2="480" y2="172" stroke="rgba(201, 164, 92, 0.4)" strokeWidth="0.8" />

                    <rect x="80" y="100" width="22" height="72" rx="1" fill="#243447" stroke="rgba(201, 164, 92, 0.2)" strokeWidth="1" />
                    <line x1="86" y1="115" x2="96" y2="115" stroke="rgba(201, 164, 92, 0.3)" strokeWidth="0.5" />
                    <line x1="86" y1="120" x2="96" y2="120" stroke="rgba(201, 164, 92, 0.3)" strokeWidth="0.5" />

                    <rect x="105" y="92" width="20" height="80" rx="1" fill="#1d2c3a" stroke="rgba(201, 164, 92, 0.2)" strokeWidth="1" />
                    <line x1="110" y1="108" x2="120" y2="108" stroke="rgba(201, 164, 92, 0.3)" strokeWidth="0.5" />

                    <rect x="128" y="105" width="24" height="67" rx="1" fill="#2a3b4f" stroke="rgba(201, 164, 92, 0.2)" strokeWidth="1" />
                    <line x1="134" y1="120" x2="146" y2="120" stroke="rgba(201, 164, 92, 0.3)" strokeWidth="0.5" />
                    <line x1="134" y1="125" x2="146" y2="125" stroke="rgba(201, 164, 92, 0.3)" strokeWidth="0.5" />

                    <rect className="lex-book-a" x="155" y="96" width="22" height="76" rx="1" fill="#243447" stroke="rgba(201, 164, 92, 0.2)" strokeWidth="1" />
                    <line x1="161" y1="112" x2="171" y2="112" stroke="rgba(201, 164, 92, 0.3)" strokeWidth="0.5" />

                    <rect x="180" y="108" width="20" height="64" rx="1" fill="#1d2c3a" stroke="rgba(201, 164, 92, 0.2)" strokeWidth="1" />
                    <line x1="185" y1="122" x2="195" y2="122" stroke="rgba(201, 164, 92, 0.3)" strokeWidth="0.5" />
                    <line x1="185" y1="127" x2="195" y2="127" stroke="rgba(201, 164, 92, 0.3)" strokeWidth="0.5" />

                    <rect x="203" y="98" width="22" height="74" rx="1" fill="#2a3b4f" stroke="rgba(201, 164, 92, 0.2)" strokeWidth="1" />
                    <line x1="209" y1="113" x2="219" y2="113" stroke="rgba(201, 164, 92, 0.3)" strokeWidth="0.5" />

                    <rect x="228" y="103" width="24" height="69" rx="1" fill="#243447" stroke="rgba(201, 164, 92, 0.2)" strokeWidth="1" />
                    <line x1="234" y1="118" x2="246" y2="118" stroke="rgba(201, 164, 92, 0.3)" strokeWidth="0.5" />

                    <rect className="lex-book-b" x="255" y="90" width="26" height="82" rx="1.5" fill="#243447" stroke="rgba(201, 164, 92, 0.2)" strokeWidth="1" />
                    <line x1="261" y1="115" x2="275" y2="115" stroke="rgba(201, 164, 92, 0.4)" strokeWidth="0.5" />
                    <line x1="261" y1="125" x2="275" y2="125" stroke="rgba(201, 164, 92, 0.4)" strokeWidth="0.5" />
                    <line x1="261" y1="135" x2="275" y2="135" stroke="rgba(201, 164, 92, 0.4)" strokeWidth="0.5" />

                    <rect x="284" y="97" width="22" height="75" rx="1" fill="#1d2c3a" stroke="rgba(201, 164, 92, 0.2)" strokeWidth="1" />
                    <line x1="290" y1="113" x2="300" y2="113" stroke="rgba(201, 164, 92, 0.3)" strokeWidth="0.5" />

                    <rect x="309" y="104" width="24" height="68" rx="1" fill="#2a3b4f" stroke="rgba(201, 164, 92, 0.2)" strokeWidth="1" />
                    <line x1="315" y1="119" x2="327" y2="119" stroke="rgba(201, 164, 92, 0.3)" strokeWidth="0.5" />
                    <line x1="315" y1="124" x2="327" y2="124" stroke="rgba(201, 164, 92, 0.3)" strokeWidth="0.5" />

                    <rect x="336" y="93" width="22" height="79" rx="1" fill="#243447" stroke="rgba(201, 164, 92, 0.2)" strokeWidth="1" />
                    <line x1="342" y1="109" x2="352" y2="109" stroke="rgba(201, 164, 92, 0.3)" strokeWidth="0.5" />

                    <rect className="lex-book-c" x="361" y="106" width="20" height="66" rx="1" fill="#1d2c3a" stroke="rgba(201, 164, 92, 0.2)" strokeWidth="1" />
                    <line x1="366" y1="121" x2="376" y2="121" stroke="rgba(201, 164, 92, 0.3)" strokeWidth="0.5" />

                    <rect x="384" y="100" width="22" height="72" rx="1" fill="#2a3b4f" stroke="rgba(201, 164, 92, 0.2)" strokeWidth="1" />
                    <line x1="390" y1="115" x2="400" y2="115" stroke="rgba(201, 164, 92, 0.3)" strokeWidth="0.5" />

                    <rect x="409" y="95" width="24" height="77" rx="1" fill="#243447" stroke="rgba(201, 164, 92, 0.2)" strokeWidth="1" />
                    <line x1="415" y1="111" x2="427" y2="111" stroke="rgba(201, 164, 92, 0.3)" strokeWidth="0.5" />
                    <line x1="415" y1="116" x2="427" y2="116" stroke="rgba(201, 164, 92, 0.3)" strokeWidth="0.5" />

                    <g className="lex-ray">
                        <ellipse cx="80" cy="135" rx="22" ry="55" fill="#C9A45C" opacity="0.18" />
                        <ellipse cx="80" cy="135" rx="14" ry="45" fill="#C9A45C" opacity="0.25" />
                        <ellipse cx="80" cy="135" rx="6" ry="35" fill="#C9A45C" opacity="0.4" />
                        <line x1="80" y1="80" x2="80" y2="180" stroke="#C9A45C" strokeWidth="0.5" opacity="0.6" />
                    </g>

                    <g className="lex-open-a" transform="translate(-115, 0)">
                        <path d="M 240 195 L 240 145 Q 240 142 243 142 L 268 142 L 268 195 Z" fill="#F4F7F8" stroke="#C9A45C" strokeWidth="0.8" opacity="0.95" />
                        <path d="M 268 142 L 293 142 Q 296 142 296 145 L 296 195 L 268 195 Z" fill="#F4F7F8" stroke="#C9A45C" strokeWidth="0.8" opacity="0.95" />
                        <line x1="244" y1="152" x2="266" y2="152" stroke="#0B1F2A" strokeWidth="0.4" opacity="0.5" />
                        <line x1="244" y1="158" x2="264" y2="158" stroke="#0B1F2A" strokeWidth="0.4" opacity="0.5" />
                        <line x1="244" y1="164" x2="266" y2="164" stroke="#0B1F2A" strokeWidth="0.4" opacity="0.5" />
                        <line x1="244" y1="170" x2="262" y2="170" stroke="#0B1F2A" strokeWidth="0.4" opacity="0.5" />
                        <line x1="244" y1="176" x2="266" y2="176" stroke="#0B1F2A" strokeWidth="0.4" opacity="0.5" />
                        <line x1="270" y1="152" x2="292" y2="152" stroke="#0B1F2A" strokeWidth="0.4" opacity="0.5" />
                        <line x1="270" y1="158" x2="290" y2="158" stroke="#0B1F2A" strokeWidth="0.4" opacity="0.5" />
                        <line x1="270" y1="164" x2="292" y2="164" stroke="#0B1F2A" strokeWidth="0.4" opacity="0.5" />
                        <line x1="270" y1="170" x2="288" y2="170" stroke="#0B1F2A" strokeWidth="0.4" opacity="0.5" />
                        <line x1="270" y1="176" x2="292" y2="176" stroke="#0B1F2A" strokeWidth="0.4" opacity="0.5" />
                        <line x1="268" y1="142" x2="268" y2="195" stroke="#C9A45C" strokeWidth="0.5" opacity="0.6" />
                    </g>

                    <g className="lex-open-b">
                        <path d="M 240 195 L 240 145 Q 240 142 243 142 L 268 142 L 268 195 Z" fill="#F4F7F8" stroke="#C9A45C" strokeWidth="0.8" opacity="0.95" />
                        <path d="M 268 142 L 293 142 Q 296 142 296 145 L 296 195 L 268 195 Z" fill="#F4F7F8" stroke="#C9A45C" strokeWidth="0.8" opacity="0.95" />
                        <line x1="244" y1="152" x2="266" y2="152" stroke="#0B1F2A" strokeWidth="0.4" opacity="0.5" />
                        <line x1="244" y1="158" x2="264" y2="158" stroke="#0B1F2A" strokeWidth="0.4" opacity="0.5" />
                        <line x1="244" y1="164" x2="266" y2="164" stroke="#0B1F2A" strokeWidth="0.4" opacity="0.5" />
                        <line x1="244" y1="170" x2="262" y2="170" stroke="#0B1F2A" strokeWidth="0.4" opacity="0.5" />
                        <line x1="244" y1="176" x2="266" y2="176" stroke="#0B1F2A" strokeWidth="0.4" opacity="0.5" />
                        <line x1="270" y1="152" x2="292" y2="152" stroke="#0B1F2A" strokeWidth="0.4" opacity="0.5" />
                        <line x1="270" y1="158" x2="290" y2="158" stroke="#0B1F2A" strokeWidth="0.4" opacity="0.5" />
                        <line x1="270" y1="164" x2="292" y2="164" stroke="#0B1F2A" strokeWidth="0.4" opacity="0.5" />
                        <line x1="270" y1="170" x2="288" y2="170" stroke="#0B1F2A" strokeWidth="0.4" opacity="0.5" />
                        <line x1="270" y1="176" x2="292" y2="176" stroke="#0B1F2A" strokeWidth="0.4" opacity="0.5" />
                        <line x1="268" y1="142" x2="268" y2="195" stroke="#C9A45C" strokeWidth="0.5" opacity="0.6" />
                    </g>

                    <g className="lex-open-c" transform="translate(105, 0)">
                        <path d="M 240 195 L 240 145 Q 240 142 243 142 L 268 142 L 268 195 Z" fill="#F4F7F8" stroke="#C9A45C" strokeWidth="0.8" opacity="0.95" />
                        <path d="M 268 142 L 293 142 Q 296 142 296 145 L 296 195 L 268 195 Z" fill="#F4F7F8" stroke="#C9A45C" strokeWidth="0.8" opacity="0.95" />
                        <line x1="244" y1="152" x2="266" y2="152" stroke="#0B1F2A" strokeWidth="0.4" opacity="0.5" />
                        <line x1="244" y1="158" x2="264" y2="158" stroke="#0B1F2A" strokeWidth="0.4" opacity="0.5" />
                        <line x1="244" y1="164" x2="266" y2="164" stroke="#0B1F2A" strokeWidth="0.4" opacity="0.5" />
                        <line x1="244" y1="170" x2="262" y2="170" stroke="#0B1F2A" strokeWidth="0.4" opacity="0.5" />
                        <line x1="244" y1="176" x2="266" y2="176" stroke="#0B1F2A" strokeWidth="0.4" opacity="0.5" />
                        <line x1="270" y1="152" x2="292" y2="152" stroke="#0B1F2A" strokeWidth="0.4" opacity="0.5" />
                        <line x1="270" y1="158" x2="290" y2="158" stroke="#0B1F2A" strokeWidth="0.4" opacity="0.5" />
                        <line x1="270" y1="164" x2="292" y2="164" stroke="#0B1F2A" strokeWidth="0.4" opacity="0.5" />
                        <line x1="270" y1="170" x2="288" y2="170" stroke="#0B1F2A" strokeWidth="0.4" opacity="0.5" />
                        <line x1="270" y1="176" x2="292" y2="176" stroke="#0B1F2A" strokeWidth="0.4" opacity="0.5" />
                        <line x1="268" y1="142" x2="268" y2="195" stroke="#C9A45C" strokeWidth="0.5" opacity="0.6" />
                    </g>

                    <g transform="translate(140, 140)">
                        <circle className="lex-particle-a" cx="0" cy="0" r="1.5" fill="#C9A45C" />
                        <circle className="lex-particle-a" cx="8" cy="0" r="1.2" fill="#C9A45C" style={{ animationDelay: '0.3s' }} />
                        <circle className="lex-particle-a" cx="16" cy="0" r="1.8" fill="#C9A45C" style={{ animationDelay: '0.6s' }} />
                    </g>
                    <g transform="translate(255, 140)">
                        <circle className="lex-particle-b" cx="0" cy="0" r="1.5" fill="#C9A45C" />
                        <circle className="lex-particle-b" cx="8" cy="0" r="1.2" fill="#C9A45C" style={{ animationDelay: '0.3s' }} />
                        <circle className="lex-particle-b" cx="16" cy="0" r="1.8" fill="#C9A45C" style={{ animationDelay: '0.6s' }} />
                        <circle className="lex-particle-b" cx="24" cy="0" r="1.2" fill="#C9A45C" style={{ animationDelay: '0.9s' }} />
                        <circle className="lex-particle-b" cx="32" cy="0" r="1.5" fill="#C9A45C" style={{ animationDelay: '1.2s' }} />
                    </g>
                    <g transform="translate(360, 140)">
                        <circle className="lex-particle-c" cx="0" cy="0" r="1.5" fill="#C9A45C" />
                        <circle className="lex-particle-c" cx="8" cy="0" r="1.2" fill="#C9A45C" style={{ animationDelay: '0.3s' }} />
                        <circle className="lex-particle-c" cx="16" cy="0" r="1.8" fill="#C9A45C" style={{ animationDelay: '0.6s' }} />
                    </g>
                </svg>
            </div>

            <div className="text-center mt-3 min-h-[24px]">
                {testoVisibile && (
                    <span
                        key={faseAttiva ?? 'attesa'}
                        className="lex-fade-text font-body text-sm text-nebbia/70 tracking-wide inline-flex items-center"
                    >
                        {testoVisibile}
                        <span className="lex-dots-container">
                            <span className="lex-dot" />
                            <span className="lex-dot" />
                            <span className="lex-dot" />
                        </span>
                    </span>
                )}
            </div>
        </div>
    )
}

// ═══════════════════════════════════════════════════════════════
// AGGIUNGI A PRATICA — popover inline con cerca
// Stesso pattern di AggiungiAEtichetta
// ═══════════════════════════════════════════════════════════════
function AggiungiAPratica({ ricerca, onRicercaSalvata, ricercaSalvataId, setRicercaSalvataId, variant = 'default', documentoOrigine = null }) {
    const { profile } = useAuth()
    const [aperto, setAperto] = useState(false)
    const [cerca, setCerca] = useState('')
    const [pratiche, setPratiche] = useState([])
    const [loading, setLoading] = useState(false)
    const [salvando, setSalvando] = useState(null)
    const [salvatoIn, setSalvatoIn] = useState(null)
    const [errore, setErrore] = useState(null)
    const containerRef = useRef(null)

    useEffect(() => {
        if (!aperto) return
        function handleClick(e) {
            if (containerRef.current && !containerRef.current.contains(e.target)) {
                setAperto(false)
            }
        }
        document.addEventListener('mousedown', handleClick)
        return () => document.removeEventListener('mousedown', handleClick)
    }, [aperto])

    useEffect(() => {
        if (!aperto) return
        async function carica() {
            setLoading(true)
            try {
                const { data: { user } } = await supabase.auth.getUser()
                const { data } = await supabase
                    .from('pratiche')
                    .select('id, titolo, cliente:cliente_id(nome, cognome)')
                    .eq('avvocato_id', user.id)
                    .eq('stato', 'aperta')
                    .order('updated_at', { ascending: false })
                    .limit(50)
                setPratiche(data ?? [])
            } finally {
                setLoading(false)
            }
        }
        carica()
    }, [aperto])

    async function salva(pratica) {
        setSalvando(pratica.id)
        setErrore(null)
        try {
            const { data: { user } } = await supabase.auth.getUser()

            if (ricercaSalvataId) {
                // Riga già creata da un altro bottone (es. etichetta): aggiorna pratica_id
                const { error } = await supabase
                    .from('ricerche')
                    .update({ pratica_id: pratica.id })
                    .eq('id', ricercaSalvataId)
                if (error) throw new Error(error.message)
            } else {
                // Prima volta: crea la riga
                const { data, error } = await supabase
                    .from('ricerche')
                    .insert({
                        pratica_id: pratica.id,
                        user_id: user.id,
                        autore_id: user.id,
                        tipo: ricerca.tipo,
                        titolo: ricerca.domanda,
                        contenuto: ricerca.tipo === 'ricerca_ai' ? ricerca.risposta : ricerca.testo,
                        metadati: {
                            sentenze: ricerca.sentenze ?? false,
                            codice: ricerca.codice ?? null,
                            ts: new Date().toISOString(),
                        },
                        ...(ricerca.tipo === 'ricerca_ai' ? campiDocumentoOrigine(documentoOrigine) : {}),
                    })
                    .select('id')
                    .single()
                if (error) throw new Error(error.message)
                if (setRicercaSalvataId) setRicercaSalvataId(data.id)
            }

            setSalvatoIn(pratica)
            setAperto(false)
            if (onRicercaSalvata) onRicercaSalvata()
        } catch (e) {
            setErrore(e.message)
        } finally {
            setSalvando(null)
        }
    }

    if (profile?.role !== 'avvocato') return null

    if (salvatoIn) return (
        <span className="font-body text-xs text-salvia flex items-center gap-1.5 px-3 py-2 border border-salvia/30 bg-salvia/5">
            <Sparkles size={11} /> Salvato in "{salvatoIn.titolo}"
        </span>
    )

    const buttonClass = variant === 'compact'
        ? 'flex items-center gap-1.5 px-2.5 py-1.5 border border-white/10 text-nebbia/50 hover:border-oro/30 hover:text-oro transition-colors font-body text-xs'
        : 'flex items-center gap-2 px-4 py-2 bg-oro/10 border border-oro/30 text-oro font-body text-sm hover:bg-oro/20 transition-colors'

    const pratichefiltrate = cerca.trim()
        ? pratiche.filter(p => p.titolo.toLowerCase().includes(cerca.toLowerCase()))
        : pratiche

    return (
        <div ref={containerRef} className="relative inline-block">
            <button
                type="button"
                onClick={() => setAperto(v => !v)}
                className={buttonClass}
            >
                <FileText size={variant === 'compact' ? 11 : 13} />
                <span>Salva in pratica</span>
            </button>

            {aperto && (
                <div className="absolute z-50 mt-2 w-80 bg-slate border border-white/10 shadow-2xl">
                    <div className="p-3 border-b border-white/5">
                        <div className="relative">
                            <Search size={12} className="absolute left-3 top-1/2 -translate-y-1/2 text-nebbia/30" />
                            <input
                                autoFocus
                                value={cerca}
                                onChange={e => setCerca(e.target.value)}
                                placeholder="Cerca pratica..."
                                className="w-full bg-petrolio border border-white/10 text-nebbia font-body text-sm pl-8 pr-8 py-2 outline-none focus:border-oro/50 placeholder:text-nebbia/25"
                            />
                            <button
                                onClick={() => setAperto(false)}
                                className="absolute right-2 top-1/2 -translate-y-1/2 text-nebbia/30 hover:text-nebbia"
                            >
                                <X size={12} />
                            </button>
                        </div>
                    </div>

                    <div className="max-h-72 overflow-y-auto">
                        {loading ? (
                            <div className="p-4 flex items-center justify-center gap-2 text-nebbia/30">
                                <span className="animate-spin w-3 h-3 border-2 border-oro border-t-transparent rounded-full" />
                                <span className="font-body text-xs">Caricamento...</span>
                            </div>
                        ) : pratichefiltrate.length === 0 ? (
                            <p className="p-4 text-center font-body text-xs text-nebbia/25">
                                {cerca ? 'Nessuna pratica trovata' : 'Nessuna pratica aperta'}
                            </p>
                        ) : (
                            pratichefiltrate.map(p => {
                                const isLoading = salvando === p.id
                                return (
                                    <button
                                        key={p.id}
                                        onClick={() => salva(p)}
                                        disabled={isLoading}
                                        className="w-full text-left px-3 py-2.5 hover:bg-petrolio/50 transition-colors border-b border-white/5 last:border-0 disabled:opacity-50"
                                    >
                                        <p className="font-body text-sm text-nebbia/80 truncate">{p.titolo}</p>
                                        {p.cliente && (
                                            <p className="font-body text-xs text-nebbia/30 mt-0.5 truncate">
                                                {p.cliente.nome} {p.cliente.cognome}
                                            </p>
                                        )}
                                        {isLoading && (
                                            <span className="font-body text-xs text-oro mt-1 flex items-center gap-1">
                                                <span className="animate-spin w-2.5 h-2.5 border border-oro border-t-transparent rounded-full" />
                                                Salvataggio...
                                            </span>
                                        )}
                                    </button>
                                )
                            })
                        )}
                    </div>

                    {errore && (
                        <div className="p-2 bg-red-900/15 border-t border-red-500/20">
                            <p className="font-body text-xs text-red-400">{errore}</p>
                        </div>
                    )}
                </div>
            )}
        </div>
    )
}

// ═══════════════════════════════════════════════════════════════
// LEX — RICERCA AI (multi-agent streaming)
// ═══════════════════════════════════════════════════════════════

// Percorso di un file del computer scritto nella domanda (29-10-2026: un utente ha incollato
// «/Users/.../atto.pdf» per dare a Lex i suoi documenti). Lex riceve solo il testo del percorso, mai il file.
const RE_PERCORSO_FILE = /(?:^|[\s"'«(])(?:file:\/\/|~\/|\/(?:Users|home|Volumes|private|mnt|media)\/|[A-Za-z]:\\|\\\\)[^\n]*?\.(?:pdf|docx?|odt|rtf|txt|pages|p7m|eml|msg|jpe?g|png|heic|xlsx?)\b/i

function RicercaAI({ codice, onRisultato, crediti, setCrediti, messaggi, onAggiornaMessaggi, onRicercaSalvata }) {
    const [domanda, setDomanda] = useState('')
    const [cercando, setCercando] = useState(false)
    const [errore, setErrore] = useState(null)
    const [conversazione, setConversazione] = useState([])
    const [faseCorrente, setFaseCorrente] = useState(null)
    const [streamingTesto, setStreamingTesto] = useState('')
    const [meta, setMeta] = useState(null)
    // PDF di una risposta: quale sta preparando, e l'eventuale avviso sotto il pulsante
    const [pdf, setPdf] = useState({ indice: null, lavoro: false, messaggio: '' })

    const [clientConversationId, setClientConversationId] = useState(() => crypto.randomUUID())

    // Riga `ricerche` condivisa tra "Salva in pratica" e "Aggiungi a etichetta"
    const [ricercaSalvataId, setRicercaSalvataId] = useState(null)
    // 07-10-2026: i documenti che la conversazione salvata ricorda (per collegarle il documento dell'archivio
    // se lo si salva dopo). 11-12-2026: tutti i file della domanda, [{ id, nome, archivioId }]
    const documentiRicercaRef = useRef([])
    // 07-10-2026: i documenti mandati a Lex con l'ultima domanda: sono quelli che la conversazione salvata ricorda,
    // come nell'app. Un documento allegato senza farci domande non conta; uno tolto dalla chat dopo la risposta
    // resta. 11-12-2026: fino a 5, nell'ordine in cui sono stati allegati.
    const [documentiUsati, setDocumentiUsati] = useState([])   // [{ id, nome, archivioId }]

    const abortControllerRef = useRef(null)

    // ── Pacchetto Lampo (30/09/2026): popup quando i crediti finiscono, invito dopo
    // l'ultima ricerca, ritorno dal pagamento con la conversazione ripristinata ──
    const [lampo, setLampo] = useState({ aperto: false, motivo: 'esauriti' })
    const [ultimaUsata, setUltimaUsata] = useState(false)
    const [ritornoLampo, setRitornoLampo] = useState(null)   // 'attesa' | 'arrivati' | 'lento' | 'annullato'

    // Al ritorno da Stripe si ritrova la ricerca lasciata per pagare.
    useEffect(() => {
        const esito = leggiEsitoLampo()
        if (!esito) return
        const sospesa = prendiRicercaInSospeso()
        if (sospesa) {
            if (Array.isArray(sospesa.conversazione)) setConversazione(sospesa.conversazione)
            if (Array.isArray(sospesa.messaggi) && onAggiornaMessaggi) onAggiornaMessaggi(sospesa.messaggi)
            if (sospesa.clientConversationId) setClientConversationId(sospesa.clientConversationId)
            if (sospesa.domanda) setDomanda(sospesa.domanda)
        }
        setRitornoLampo(esito === 'ok' ? 'attesa' : 'annullato')
    }, [])

    // Dopo il pagamento i crediti li accredita il webhook di Stripe, di solito in pochi
    // secondi: si controlla il saldo ogni 2 s per mezzo minuto.
    useEffect(() => {
        if (ritornoLampo !== 'attesa') return
        let volte = 0
        let fermo = false
        const timer = setInterval(async () => {
            volte += 1
            const saldo = await leggiSaldoCrediti().catch(() => 0)
            if (fermo) return
            if (saldo > 0) {
                setCrediti(saldo)
                setRitornoLampo('arrivati')
                clearInterval(timer)
            } else if (volte >= 15) {
                setRitornoLampo('lento')
                clearInterval(timer)
            }
        }, 2000)
        return () => { fermo = true; clearInterval(timer) }
    }, [ritornoLampo])

    // ── Documenti allegati (effimeri: l'analisi dura 4 ore) ──
    // Arrivano dal dispositivo (e si possono salvare in archivio) oppure dall'archivio
    // (si usa il testo che l'archivio ha già letto, niente nuovo caricamento).
    // 11-12-2026: fino a 5 file per domanda. Il 09-12 un utente aveva un preliminare e una proposta di proroga e Lex
    // poteva leggerne uno solo. I file si leggono uno alla volta, nell'ordine in cui arrivano, e intanto la domanda
    // aspetta. Ogni file ha il suo nome, la sua × e il suo «Vuoi salvarlo nel tuo archivio?». Lex li riceve tutti
    // (documento_ids; documento_id resta il primo, per il Lead di prima): con un file solo la richiesta è quella di sempre.
    const [documenti, setDocumenti] = useState([])   // [{ chiave, id, nome, n_chunk, troncato, scadenza, origine, archivioId, firma }]
    const [inLettura, setInLettura] = useState([])   // [{ chiave, nome }]: la coda; il primo si sta leggendo
    const codaRef = useRef([])                       // [{ chiave, nome, file } | { chiave, nome, archivio }]
    const lettoreAttivoRef = useRef(false)
    const [erroriDoc, setErroriDoc] = useState([])
    const fileInputRef = useRef(null)
    const [trascinando, setTrascinando] = useState(false)
    const [notaAllegato, setNotaAllegato] = useState(null)

    const { profile } = useAuth()
    const titolareArchivio = titolareDi(profile)
    const [pickerArchivio, setPickerArchivio] = useState(false)
    // File e testo dei documenti dal dispositivo: servono per salvarli senza rileggerli (chiave → { file, testo }).
    // Restano solo in memoria nella pagina.
    const daSalvareRef = useRef(new Map())
    // Salvataggio in archivio di ogni documento dal dispositivo, chiave → { fase, ... }
    // fase: chiedi | verifica | categoria | salvando | salvato | errore
    const [salvataggi, setSalvataggi] = useState({})
    const statoSalvataggio = (chiave, stato) => setSalvataggi(tutti => {
        const nuovi = { ...tutti }
        if (stato) nuovi[chiave] = stato
        else delete nuovi[chiave]
        return nuovi
    })

    const caricandoDoc = inLettura.length > 0
    const postiLiberi = () => MAX_DOCUMENTI_PER_DOMANDA - documenti.length - codaRef.current.length
    const elencoNomi = nomi => nomi.map(n => `«${n}»`).join(', ')
    const firmaFile = file => `${file.name}|${file.size}`

    // File dal dispositivo: estrazione del testo, poi indicizzazione effimera
    async function leggiDalDispositivo(file) {
        const { data: { session } } = await supabase.auth.getSession()

        // 1) estrazione del testo (con OCR di fallback lato server)
        const formData = new FormData()
        formData.append('file', file)
        const resTesto = await fetch(
            `${import.meta.env.VITE_SUPABASE_URL}/functions/v1/extract-pdf-text`,
            { method: 'POST', headers: { Authorization: `Bearer ${session?.access_token}` }, body: formData }
        )
        const jsonTesto = await resTesto.json()
        if (!jsonTesto.ok) throw new Error(jsonTesto.error ?? 'Estrazione del testo non riuscita')

        // 2) indicizzazione effimera: il file NON viene salvato, solo il testo
        const resDoc = await fetch(
            `${import.meta.env.VITE_SUPABASE_URL}/functions/v1/analizza-documento`,
            {
                method: 'POST',
                headers: { Authorization: `Bearer ${session?.access_token}`, 'Content-Type': 'application/json' },
                body: JSON.stringify({ testo: jsonTesto.testo, nome_file: file.name }),
            }
        )
        const jsonDoc = await resDoc.json()
        if (!jsonDoc.ok) throw new Error(jsonDoc.error ?? 'Indicizzazione non riuscita')

        return {
            documento: {
                id: jsonDoc.documento_id,
                nome: file.name,
                n_chunk: jsonDoc.n_chunk,
                troncato: jsonDoc.troncato,
                scadenza: jsonDoc.expires_at,
                origine: 'dispositivo',
                firma: firmaFile(file),
            },
            daSalvare: { file, testo: jsonTesto.testo },
        }
    }

    // Documento già in archivio: si analizza il testo che l'archivio ha già letto
    async function leggiDallArchivio(doc) {
        const { data: { session } } = await supabase.auth.getSession()
        const res = await fetch(
            `${import.meta.env.VITE_SUPABASE_URL}/functions/v1/analizza-documento`,
            {
                method: 'POST',
                headers: { Authorization: `Bearer ${session?.access_token}`, 'Content-Type': 'application/json' },
                body: JSON.stringify({ archivio_documento_id: doc.id }),
            }
        )
        const json = await res.json()
        if (!json.ok) throw new Error(json.error ?? 'Indicizzazione non riuscita')
        return {
            documento: {
                id: json.documento_id,
                nome: json.nome_file ?? doc.titolo,
                n_chunk: json.n_chunk,
                troncato: json.troncato,
                scadenza: json.expires_at,
                origine: 'archivio',
                archivioId: doc.id,
            },
            daSalvare: null,
        }
    }

    // La coda: un file alla volta, nell'ordine in cui sono arrivati. Un file che non si legge lo dice col suo nome;
    // gli altri proseguono.
    async function leggiCoda() {
        if (lettoreAttivoRef.current) return
        lettoreAttivoRef.current = true
        try {
            while (codaRef.current.length > 0) {
                const voce = codaRef.current[0]
                try {
                    const letto = voce.file ? await leggiDalDispositivo(voce.file) : await leggiDallArchivio(voce.archivio)
                    setDocumenti(ds => [...ds, { ...letto.documento, chiave: voce.chiave }])
                    if (letto.daSalvare) {
                        daSalvareRef.current.set(voce.chiave, letto.daSalvare)
                        statoSalvataggio(voce.chiave, { fase: 'chiedi' })
                    }
                } catch (err) {
                    setErroriDoc(e => [...e, `«${voce.nome}»: ${err.message}`])
                } finally {
                    codaRef.current = codaRef.current.slice(1)
                    setInLettura(codaRef.current.map(v => ({ chiave: v.chiave, nome: v.nome })))
                }
            }
        } finally {
            lettoreAttivoRef.current = false
        }
    }

    function accoda(voci) {
        codaRef.current = [...codaRef.current, ...voci]
        setInLettura(codaRef.current.map(v => ({ chiave: v.chiave, nome: v.nome })))
        leggiCoda()
    }

    // File dal dispositivo, scelti o trascinati (anche più insieme): in coda, fino a 5 per domanda
    function allegaFile(lista) {
        const files = Array.from(lista ?? [])
        if (files.length === 0) return
        setNotaAllegato(null)
        setErroriDoc([])
        const ammessi = files.filter(f => /\.(pdf|docx?|txt)$/i.test(f.name))
        if (ammessi.length === 0) {
            setNotaAllegato('Si possono allegare file PDF, Word o di testo.')
            return
        }
        // lo stesso file (nome e dimensione) si allega una volta sola
        const presenti = new Set([
            ...documenti.map(d => d.firma).filter(Boolean),
            ...codaRef.current.filter(v => v.file).map(v => firmaFile(v.file)),
        ])
        const nuovi = []
        const doppi = []
        for (const f of ammessi) {
            if (presenti.has(firmaFile(f))) doppi.push(f.name)
            else { presenti.add(firmaFile(f)); nuovi.push(f) }
        }
        const presi = nuovi.slice(0, Math.max(0, postiLiberi()))
        const note = []
        if (ammessi.length < files.length) note.push('Ho allegato i file PDF, Word e di testo: sono i formati che Lex legge.')
        if (doppi.length > 0) note.push(doppi.length === 1 ? `«${doppi[0]}» è già allegato.` : `${elencoNomi(doppi)} sono già allegati.`)
        if (nuovi.length > presi.length) {
            note.push(presi.length === 0
                ? `Sono allegati ${MAX_DOCUMENTI_PER_DOMANDA} documenti, il massimo per una domanda.`
                : `Lex legge fino a ${MAX_DOCUMENTI_PER_DOMANDA} documenti per domanda: ho allegato ${elencoNomi(presi.map(f => f.name))}.`)
        }
        setNotaAllegato(note.length > 0 ? note.join(' ') : null)
        if (presi.length > 0) accoda(presi.map(f => ({ chiave: crypto.randomUUID(), nome: f.name, file: f })))
    }

    // Documento dall'archivio: uno alla volta, in coda come gli altri
    function allegaDaArchivio(doc) {
        setPickerArchivio(false)
        setNotaAllegato(null)
        setErroriDoc([])
        const nome = doc.titolo || 'Documento'
        if (documenti.some(d => d.archivioId === doc.id) || codaRef.current.some(v => v.archivio?.id === doc.id)) {
            setNotaAllegato(`«${nome}» è già allegato.`)
            return
        }
        if (postiLiberi() <= 0) {
            setNotaAllegato(`Sono allegati ${MAX_DOCUMENTI_PER_DOMANDA} documenti, il massimo per una domanda.`)
            return
        }
        accoda([{ chiave: crypto.randomUUID(), nome, archivio: doc }])
    }

    function rimuoviDocumento(chiave) {
        setDocumenti(ds => ds.filter(d => d.chiave !== chiave))
        daSalvareRef.current.delete(chiave)
        statoSalvataggio(chiave, null)
        setNotaAllegato(null)
    }

    // ── File trascinati sul riquadro della domanda (30-10-2026) ──
    // Entrano come «dal tuo dispositivo» (dall'11-12-2026 anche più insieme, fino a 5). Prima il browser apriva il file
    // al posto della pagina oppure (Safari) scriveva nella domanda il suo percorso: Lex riceveva il percorso e mai il
    // documento.
    const conFile = e => Array.from(e.dataTransfer?.types ?? []).includes('Files')

    function sopraConFile(e) {
        if (!conFile(e)) return
        e.preventDefault()
        e.dataTransfer.dropEffect = 'copy'
        if (!trascinando) setTrascinando(true)
    }

    function fuoriConFile(e) {
        // dragleave scatta anche passando da un elemento interno all'altro: conta solo l'uscita dal riquadro
        if (e.currentTarget.contains(e.relatedTarget)) return
        setTrascinando(false)
    }

    function lasciaFile(e) {
        if (!conFile(e)) return
        e.preventDefault()
        setTrascinando(false)
        const files = Array.from(e.dataTransfer.files ?? [])
        if (files.length === 0 || cercando) return
        allegaFile(files)
    }

    // 07-10-2026: la conversazione era già salvata con questo documento: ora punta al documento dell'archivio.
    // 11-12-2026: con due o più file si riscrive l'elenco dei file (il database ricontrolla ogni documento).
    async function collegaRicercaSalvata(idEffimero, archivioId) {
        const ricordati = documentiRicercaRef.current
        if (!ricercaSalvataId || !idEffimero || !ricordati.some(u => u.id === idEffimero)) return
        const aggiornati = ricordati.map(u => (u.id === idEffimero ? { ...u, archivioId } : u))
        documentiRicercaRef.current = aggiornati
        const campi = aggiornati.length === 1
            ? { archivio_documento_id: archivioId }
            : campiDocumentoOrigine(origineDaDocumenti(aggiornati))
        const { error } = await supabase
            .from('ricerche')
            .update(campi)
            .eq('id', ricercaSalvataId)
        if (error) console.warn('collegamento ricerca-documento non salvato:', error.message)
    }

    // «Salva»: prima lo spazio (stessa regola del server), poi la scelta della categoria
    async function chiediCategoria(chiave) {
        const daSalvare = daSalvareRef.current.get(chiave)
        if (!daSalvare) {
            statoSalvataggio(chiave, { fase: 'errore', messaggio: 'Il file non è più disponibile: ricaricalo per salvarlo.' })
            return
        }
        statoSalvataggio(chiave, { fase: 'verifica' })
        try {
            const [spazio, categorie] = await Promise.all([
                leggiSpazioArchivio(titolareArchivio),
                leggiCategorieArchivio(titolareArchivio),
            ])
            const blocco = motivoBloccoArchivio(spazio, daSalvare.file.size)
            if (blocco) {
                statoSalvataggio(chiave, { fase: 'errore', messaggio: blocco, acquista: spazio.scrivibile ? 'spazio' : 'rinnova' })
                return
            }
            statoSalvataggio(chiave, { fase: 'categoria', categorie, categoriaId: '' })
        } catch (err) {
            statoSalvataggio(chiave, { fase: 'errore', messaggio: err.message })
        }
    }

    async function confermaSalvataggio(chiave) {
        const daSalvare = daSalvareRef.current.get(chiave)
        const scelta = salvataggi[chiave]
        const allegato = documenti.find(d => d.chiave === chiave)
        if (!daSalvare || scelta?.fase !== 'categoria') return
        statoSalvataggio(chiave, { ...scelta, fase: 'salvando' })
        try {
            const doc = await salvaInArchivio({
                file: daSalvare.file,
                testo: daSalvare.testo,
                titolareId: titolareArchivio,
                userId: profile.id,
                categoriaId: scelta.categoriaId || null,
            })
            daSalvareRef.current.delete(chiave)
            setDocumenti(ds => ds.map(d => (d.chiave === chiave ? { ...d, origine: 'archivio', archivioId: doc.id } : d)))
            // se è uno dei documenti delle risposte, quella che si salverà punterà all'archivio
            setDocumentiUsati(us => us.map(u => (u.id === allegato?.id ? { ...u, archivioId: doc.id } : u)))
            await collegaRicercaSalvata(allegato?.id, doc.id)
            statoSalvataggio(chiave, {
                fase: 'salvato',
                categoria: scelta.categorie.find(c => c.id === scelta.categoriaId)?.nome ?? 'Senza categoria',
            })
        } catch (err) {
            statoSalvataggio(chiave, {
                fase: 'errore',
                messaggio: err.message,
                acquista: /sola lettura/i.test(err.message) ? 'rinnova' : /spazio/i.test(err.message) ? 'spazio' : null,
            })
        }
    }

    async function cerca(domandaInput, opzioni = {}) {
        const domandaCorrente = domandaInput ?? domanda
        if (!domandaCorrente.trim()) return
        // 11-12-2026: mentre un documento si legge la domanda aspetta (il pulsante è spento)
        if (caricandoDoc) return
        if (crediti !== null && crediti <= 0) {
            // Si propone il Pacchetto Lampo; la domanda resta nella casella per quando si riparte.
            if (domandaInput && !domanda.trim()) setDomanda(domandaCorrente)
            setLampo({ aperto: true, motivo: 'esauriti' })
            return
        }
        setRitornoLampo(null)
        setUltimaUsata(false)

        // 11-12-2026: documenti allegati non più disponibili (restano 4 ore): si tolgono dall'elenco, col loro nome, e la
        // domanda resta nella casella. Prima lo diceva Lex dopo l'invio (senza scalare il credito).
        const scaduti = documenti.filter(d => d.scadenza && new Date(d.scadenza) <= new Date())
        if (scaduti.length > 0) {
            for (const d of scaduti) rimuoviDocumento(d.chiave)
            setErroriDoc([scaduti.length === 1
                ? `«${scaduti[0].nome}» non è più disponibile: i documenti restano a disposizione di Lex per 4 ore. Allegalo di nuovo e invia la domanda.`
                : `${elencoNomi(scaduti.map(d => d.nome))} non sono più disponibili: i documenti restano a disposizione di Lex per 4 ore. Allegali di nuovo e invia la domanda.`])
            if (domandaInput && !domanda.trim()) setDomanda(domandaCorrente)
            return
        }

        if (!opzioni.tipoRichiesta || opzioni.tipoRichiesta === 'query_iniziale') {
            setDomanda('')
        }
        setCercando(true)
        setErrore(null)
        setFaseCorrente(null)
        setStreamingTesto('')
        setMeta(null)
        // la domanda parte con i documenti allegati: sono gli ultimi documenti usati
        const inviati = documenti
        if (inviati.length > 0) setDocumentiUsati(inviati.map(d => ({ id: d.id, nome: d.nome, archivioId: d.archivioId ?? null })))

        const nuovaConv = [...conversazione, { role: 'user', content: domandaCorrente }]
        setConversazione(nuovaConv)

        abortControllerRef.current = new AbortController()

        try {
            const { data: { session } } = await supabase.auth.getSession()
            const res = await fetch(
                `${import.meta.env.VITE_SUPABASE_URL}/functions/v1/lex-lead`,
                {
                    method: 'POST',
                    headers: {
                        Authorization: `Bearer ${session.access_token}`,
                        'Content-Type': 'application/json',
                    },
                    body: JSON.stringify({
                        domanda: domandaCorrente,
                        messaggi: messaggi ?? [],
                        tipo_richiesta: opzioni.tipoRichiesta ?? 'query_iniziale',
                        subagent_target: opzioni.subagentTarget,
                        filtro_approfondimento: opzioni.filtroApprofondimento,
                        client_conversation_id: clientConversationId,
                        documento_id: inviati[0]?.id ?? null,
                        // 11-12-2026: con due o più file anche tutti gli id, nell'ordine in cui sono stati allegati
                        ...(inviati.length >= 2 ? { documento_ids: inviati.map(d => d.id) } : {}),
                    }),
                    signal: abortControllerRef.current.signal,
                }
            )

            if (!res.ok) {
                const errBody = await res.json().catch(() => ({ error: 'Errore sconosciuto' }))
                if (errBody.crediti_esauriti) {
                    setErrore('crediti_esauriti')
                    setCrediti(0)
                    setDomanda(domandaCorrente)   // la domanda torna nella casella per quando si riparte
                    setLampo({ aperto: true, motivo: 'esauriti' })
                } else {
                    setErrore(sanitizzaErrore(errBody.error) ?? `Il servizio non ha risposto (codice ${res.status}). Riprova tra qualche istante.`)
                }
                setConversazione(conversazione)
                setCercando(false)
                return
            }

            const reader = res.body.getReader()
            const decoder = new TextDecoder()
            let buffer = ''
            let testoAccumulato = ''
            let metaFinale = null
            let doneRicevuto = false
            let tipoRisposta = null

            let eventoCorrente = null   // FUORI dal while: deve persistere tra le reader.read()
            while (true) {
                const { value, done } = await reader.read()
                if (done) break

                buffer += decoder.decode(value, { stream: true })
                const lines = buffer.split('\n')
                buffer = lines.pop() ?? ''

                for (const line of lines) {
                    if (!line.trim()) continue

                    if (line.startsWith('event: ')) {
                        eventoCorrente = line.slice(7).trim()
                        continue
                    }

                    if (line.startsWith('data: ')) {
                        const payload = line.slice(6).trim()
                        try {
                            const data = JSON.parse(payload)

                            if (eventoCorrente === 'fase') {
                                if (data.fase === 'rigetto' || data.fase === 'no_copertura') {
                                    setFaseCorrente(null)
                                } else {
                                    setFaseCorrente(data.fase)
                                }
                            }

                            if (eventoCorrente === 'chunk') {
                                testoAccumulato += data.text ?? ''
                                setStreamingTesto(testoAccumulato)
                                if (faseCorrente !== null) setFaseCorrente(null)
                            }

                            if (eventoCorrente === 'done') {
                                doneRicevuto = true
                                if (data.stop_reason === 'max_tokens') {
                                    // 13-12-2026: Lex chiude la risposta con una nota su come proseguire (per i documenti da
                                    // scaricare resta l'avviso, perché la nota finirebbe dentro il Word)
                                    if (data.meta?.documento) {
                                        setErrore('La risposta ha raggiunto il limite di lunghezza: il finale potrebbe essere incompleto. Puoi chiedere "continua" per la parte restante.')
                                    } else {
                                        testoAccumulato += notaLimite(inviati.length)
                                        setStreamingTesto(testoAccumulato)
                                    }
                                }
                                metaFinale = data.meta
                                tipoRisposta = data.tipo_risposta
                                if (data.crediti_rimasti !== undefined) {
                                    setCrediti(data.crediti_rimasti)
                                    if (data.crediti_rimasti === 0) setUltimaUsata(true)
                                }
                            }

                            if (eventoCorrente === 'error') {
                                setErrore(sanitizzaErrore(data.error) ?? 'La risposta si è interrotta. Riprova tra qualche istante.')
                            }
                        } catch (e) {
                            // ignore malformed
                        }
                    }
                }
            }

            // Se lo stream si chiude SENZA l'evento 'done', la risposta e' mozza.
            // Prima veniva salvata come se fosse intera e senza alcun avviso:
            // un avvocato non deve scambiare mezzo ragionamento per il tutto.
            if (!doneRicevuto && testoAccumulato) {
                setErrore('La risposta si e\u0300 interrotta prima della fine: il testo qui sotto e\u0300 parziale. Rilancia la domanda per averla completa.')
            }

            // 11-12-2026: due o più file a un Lead che ne legge uno solo (la versione di prima non risponde con
            // documenti_letti): la risposta si basa sul primo, e lo si dice
            if (inviati.length >= 2 && doneRicevuto && tipoRisposta !== 'rigettata' && tipoRisposta !== 'messaggio_standard'
                && metaFinale?.documenti_letti === undefined) {
                setNotaAllegato(`Questa risposta si basa sul primo documento allegato, «${inviati[0].nome}». Per gli altri documenti fai una domanda per ciascuno, allegandolo da solo.`)
            }

            const messaggioCompleto = {
                role: 'assistant',
                content: testoAccumulato,
                meta: metaFinale,
                tipo_risposta: tipoRisposta,
                interrotta: !doneRicevuto || undefined,
            }
            const convFinale = [...nuovaConv, messaggioCompleto]
            setConversazione(convFinale)
            setStreamingTesto('')
            setMeta(metaFinale)

            const nuoviMessaggi = [
                ...(messaggi ?? []),
                { role: 'user', content: domandaCorrente },
                { role: 'assistant', content: testoAccumulato },
            ]
            if (onAggiornaMessaggi) onAggiornaMessaggi(nuoviMessaggi)
            if (onRisultato) onRisultato({
                tipo: 'ricerca_ai',
                domanda: domandaCorrente,
                risposta: testoAccumulato,
                meta: metaFinale,
                codice,
                ts: new Date()
            })

        } catch (e) {
            if (e.name === 'AbortError') {
                setConversazione(conversazione)
            } else {
                setErrore(sanitizzaErrore(e) ?? 'Si è verificato un errore temporaneo. Riprova tra qualche istante.')
                setConversazione(conversazione)
            }
        } finally {
            setCercando(false)
            setFaseCorrente(null)
            abortControllerRef.current = null
        }
    }

    // PDF di una risposta (25/09/2026): il testo di Lex impaginato cosi' com'e',
    // con titolo, punti fermi e sintesi scritti da Sonnet. Nessun credito.
    // Il modulo (pdfmake + caratteri) si carica solo qui, al click.
    async function scaricaPdf(indice) {
        if (pdf.lavoro) return
        setPdf({ indice, lavoro: true, messaggio: '' })
        try {
            const { scaricaPdfRisposta } = await import('@/lib/pdf/pdfRisposta')
            const domandaDellaRisposta = conversazione.slice(0, indice).reverse().find((m) => m.role === 'user')?.content ?? ''
            const { avviso } = await scaricaPdfRisposta({ domanda: domandaDellaRisposta, risposta: senzaNotaLimite(conversazione[indice].content) })
            setPdf({ indice, lavoro: false, messaggio: avviso ?? '' })
        } catch (e) {
            setPdf({ indice, lavoro: false, messaggio: sanitizzaErrore(e) ?? 'Non sono riuscito a creare il PDF. Riprova tra qualche istante.' })
        }
    }

    function nuovaSessione() {
        if (abortControllerRef.current) abortControllerRef.current.abort()
        setConversazione([])
        setStreamingTesto('')
        setFaseCorrente(null)
        setMeta(null)
        setClientConversationId(crypto.randomUUID())
        setRicercaSalvataId(null)
        documentiRicercaRef.current = []
        setDocumentiUsati([])
        if (onAggiornaMessaggi) onAggiornaMessaggi([])
    }

    // Conversazione salvata (in una pratica o in un'etichetta): si ricorda quali documenti ha registrato
    function ricercaSalvata(id) {
        setRicercaSalvataId(id)
        documentiRicercaRef.current = documentiUsati
    }

    // { archivioId, nome } del primo file; con due o più file anche l'elenco (vedi documentoOrigine.js)
    const documentoOrigine = origineDaDocumenti(documentiUsati)

    function approfondisci(filtro_key, label, subagent_source) {
        cerca(`Approfondisci: ${label}`, {
            tipoRichiesta: 'approfondimento',
            subagentTarget: subagent_source,
            filtroApprofondimento: filtro_key,
        })
    }

    const markdownComponents = {
        h2: ({ children }) => <h2 className="font-display text-base font-semibold text-nebbia mt-4 mb-2">{children}</h2>,
        h3: ({ children }) => <h3 className="font-body text-sm font-semibold text-nebbia/80 mt-3 mb-1">{children}</h3>,
        strong: ({ children }) => <strong className="font-semibold text-nebbia">{children}</strong>,
        em: ({ children }) => <em className="italic text-nebbia/80">{children}</em>,
        ul: ({ children }) => <ul className="list-disc list-inside space-y-1 text-nebbia/70 my-2">{children}</ul>,
        ol: ({ children }) => <ol className="list-decimal list-inside space-y-1 text-nebbia/70 my-2">{children}</ol>,
        li: ({ children }) => <li className="font-body text-sm break-words">{children}</li>,
        p: ({ children }) => <p className="font-body text-sm text-nebbia/80 leading-relaxed break-words">{children}</p>,
        hr: () => <hr className="my-4 border-white/10" />,
        a: ({ href, children }) => {
            if (!href) return <span>{children}</span>

            const isAreaUtente = window.location.pathname.startsWith('/area')
            const prefix = isAreaUtente ? '/area' : '/banca-dati'

            let finalHref = href

            if (href.startsWith('/banca-dati/norma/')) {
                const id = href.split('/').pop()
                finalHref = `${prefix}/norma/${id}`
            } else if (href.startsWith('/banca-dati/archivio/')) {
                const id = href.split('/').pop()
                finalHref = `${prefix}/norma/${id}`
            } else if (href.startsWith('/banca-dati/')) {
                finalHref = href.replace('/banca-dati/', `${prefix}/`)
            }

            return (
                <a
                    href={finalHref}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="text-oro hover:text-oro/80 underline decoration-oro/30 hover:decoration-oro transition-colors break-words"
                >
                    {children}
                </a>
            )
        },
    }

    return (
        <div className="bg-slate border border-white/5">
            <div className="flex flex-wrap items-center justify-between gap-2 px-4 sm:px-5 py-3 border-b border-white/5">
                <div className="flex items-center gap-2">
                    <Sparkles size={14} className="text-salvia" />
                    <p className="font-body text-sm font-medium text-nebbia">Lex — AI Assistant</p>
                    {conversazione.length > 0 && (
                        <span className="font-body text-xs text-salvia/60 border border-salvia/20 px-2 py-0.5">
                            {Math.floor(conversazione.length / 2) === 1 ? '1 scambio' : `${Math.floor(conversazione.length / 2)} scambi`}
                        </span>
                    )}
                </div>
                <div className="flex items-center gap-3">
                    {crediti !== null && <span className="font-body text-xs text-nebbia/30">{crediti} crediti</span>}
                    {conversazione.length > 0 && (
                        <button onClick={nuovaSessione} className="font-body text-xs text-nebbia/30 hover:text-red-400 transition-colors">
                            Nuova sessione
                        </button>
                    )}
                </div>
            </div>

            {conversazione.length > 0 && (
                <div className="px-4 sm:px-5 py-4 space-y-5">
                    {conversazione.map((m, i) => (
                        <div key={i} className="space-y-2">
                            <div className="flex items-center gap-2">
                                <span className={`font-body text-xs font-medium ${m.role === 'user' ? 'text-oro/70' : 'text-salvia/70'}`}>
                                    {m.role === 'user' ? 'Tu' : 'Lex'}
                                </span>
                                {m.tipo_risposta === 'rigettata' && (
                                    <span className="font-body text-[10px] text-nebbia/40 border border-white/10 px-1.5 py-0.5 uppercase tracking-wider">
                                        non interpretata
                                    </span>
                                )}
                                {m.tipo_risposta === 'messaggio_standard' && (
                                    <span className="font-body text-[10px] text-nebbia/40 border border-white/10 px-1.5 py-0.5 uppercase tracking-wider">
                                        nessun risultato
                                    </span>
                                )}
                            </div>

                            {m.role === 'user' ? (
                                <p className="font-body text-sm text-nebbia/60 leading-relaxed break-words">{m.content}</p>
                            ) : (
                                <div className="font-body text-sm text-nebbia/80 leading-relaxed space-y-2 break-words">
                                    {/* 08-10-2026: l'utente ha chiesto di scrivere un documento: foglio con Word, PDF e Copia */}
                                    {m.meta?.documento ? (
                                        <DocumentoLex markdown={m.content} tipo={m.meta.documento.tipo}
                                            onModifica={(nuovo) => {
                                                // Il testo corretto vale anche per Lex: la cronologia che riceve sono i messaggi
                                                const vecchio = m.content
                                                setConversazione((c) => c.map((x, k) => (k === i ? { ...x, content: nuovo } : x)))
                                                onAggiornaMessaggi?.((lista) => {
                                                    const elenco = lista ?? []
                                                    let j = elenco.length - 1
                                                    while (j >= 0 && !(elenco[j].role === 'assistant' && elenco[j].content === vecchio)) j--
                                                    return j < 0 ? elenco : elenco.map((x, k) => (k === j ? { ...x, content: nuovo } : x))
                                                })
                                            }} />
                                    ) : (
                                        <MarkdownMemo components={markdownComponents}>
                                            {m.content}
                                        </MarkdownMemo>
                                    )}

                                    {!m.meta?.documento && m.meta?.approfondimenti_disponibili?.length > 0 && (
                                        <div className="mt-5 pt-4 border-t border-white/5 space-y-3">
                                            <div className="flex items-center gap-2">
                                                <Sparkles size={12} className="text-salvia" />
                                                <p className="font-body text-xs font-medium text-salvia uppercase tracking-widest">
                                                    Approfondimenti suggeriti
                                                </p>
                                            </div>
                                            <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
                                                {m.meta.approfondimenti_disponibili.map((a, idx) => (
                                                    <button
                                                        key={idx}
                                                        onClick={() => approfondisci(a.filtro_key, a.label, a.subagent_source)}
                                                        disabled={cercando || caricandoDoc}
                                                        className="text-left bg-petrolio border border-salvia/15 hover:border-salvia/40 p-3 transition-colors disabled:opacity-40 group"
                                                    >
                                                        <div className="flex items-start justify-between gap-2 mb-1">
                                                            <p className="font-body text-xs font-medium text-nebbia/80 group-hover:text-salvia transition-colors leading-snug">
                                                                {a.label}
                                                            </p>
                                                            <span className="font-body text-[10px] text-salvia/60 shrink-0 mt-0.5">
                                                                {a.conteggio}
                                                            </span>
                                                        </div>
                                                        {a.teaser && (
                                                            <p className="font-body text-xs text-nebbia/40 line-clamp-2 leading-relaxed break-words">
                                                                {a.teaser}
                                                            </p>
                                                        )}
                                                    </button>
                                                ))}
                                            </div>
                                        </div>
                                    )}

                                    {m.content && !m.interrotta && !m.meta?.documento && m.tipo_risposta !== 'rigettata' && m.tipo_risposta !== 'messaggio_standard' && (
                                        <div className="mt-5 flex flex-wrap items-center gap-3">
                                            <button
                                                onClick={() => scaricaPdf(i)}
                                                disabled={pdf.lavoro || cercando}
                                                className="flex items-center gap-1.5 font-body text-xs text-nebbia/50 hover:text-oro border border-white/10 hover:border-oro/40 px-3 py-1.5 transition-colors disabled:opacity-40"
                                            >
                                                {pdf.lavoro && pdf.indice === i
                                                    ? <><Loader2 size={12} className="animate-spin" /> Preparo il PDF…</>
                                                    : <><FileDown size={12} /> Scarica PDF</>}
                                            </button>
                                            {!pdf.lavoro && pdf.indice === i && pdf.messaggio && (
                                                <span className="font-body text-xs text-nebbia/40">{pdf.messaggio}</span>
                                            )}
                                        </div>
                                    )}

                                    {/* Trasparenza AI — art. 50 AI Act / art. 13 L. 132/2025:
                                        ogni risposta è marcata come generata da un sistema di IA. */}
                                    <p className="mt-5 pt-3 border-t border-white/5 font-body text-xs text-nebbia/35 leading-relaxed">
                                        Contenuto generato con intelligenza artificiale. Lex può commettere errori:
                                        verifica sempre le fonti citate prima dell'uso professionale.
                                    </p>
                                </div>
                            )}
                        </div>
                    ))}

                    {cercando && (
                        <div className="space-y-3">
                            <div className="flex items-center gap-2">
                                <span className="font-body text-xs font-medium text-salvia/70">Lex</span>
                            </div>

                            {streamingTesto.length === 0 && (
                                <LexAnimazione faseAttiva={faseCorrente} />
                            )}

                            {streamingTesto.length > 0 && (
                                <div className="font-body text-sm text-nebbia/80 leading-relaxed space-y-2 break-words">
                                    <ReactMarkdown components={markdownComponents}>
                                        {streamingTesto}
                                    </ReactMarkdown>
                                    <span className="inline-block w-1 h-4 bg-oro/60 align-middle animate-pulse ml-0.5" />
                                </div>
                            )}
                        </div>
                    )}
                </div>
            )}

            {/* Salvataggio in pratica + etichetta — popover inline entrambi */}
            {conversazione.length >= 2 && !cercando && (
                <div className="px-4 sm:px-5 pb-3 flex flex-wrap gap-2 [&>div>button]:h-[40px] lg:[&>div>button]:h-[38px]">
                    <AggiungiAPratica
                        ricerca={{
                            tipo: 'ricerca_ai',
                            domanda: conversazione[0]?.content ?? '',
                            risposta: conversazione
                                .filter(m => m.role === 'assistant')
                                .map(m => m.content)
                                .join('\n\n---\n\n'),
                            codice
                        }}
                        onRicercaSalvata={onRicercaSalvata}
                        ricercaSalvataId={ricercaSalvataId}
                        setRicercaSalvataId={ricercaSalvata}
                        documentoOrigine={documentoOrigine}
                    />
                    <AggiungiAEtichetta
                        key={clientConversationId}
                        elemento={{ tipo: 'ricerca_ai' }}
                        domanda={conversazione[0]?.content ?? ''}
                        risposta={conversazione
                            .filter(m => m.role === 'assistant')
                            .map(m => m.content)
                            .join('\n\n---\n\n')}
                        metadati={{
                            codice,
                            tipo_query: 'banca_dati',
                            ts: new Date().toISOString(),
                        }}
                        ricercaIdEsterno={ricercaSalvataId}
                        onRicercaCreata={ricercaSalvata}
                        documentoOrigine={documentoOrigine}
                    />
                </div>
            )}

            {/* Input area: accetta anche i file trascinati (vedi lasciaFile) */}
            <div
                className={`px-4 sm:px-5 py-4 space-y-3 border-t border-white/5 transition-colors ${trascinando ? 'bg-salvia/5 ring-1 ring-inset ring-salvia/40' : ''}`}
                onDragEnter={sopraConFile}
                onDragOver={sopraConFile}
                onDragLeave={fuoriConFile}
                onDrop={lasciaFile}
            >
                {conversazione.length === 0 && (
                    <p className="font-body text-xs text-nebbia/30">
                        Descrivi il caso legale — Lex consulterà norme, giurisprudenza e prassi.
                    </p>
                )}
                {conversazione.length === 0 && (
                    <div className="bg-petrolio/60 border border-salvia/10 px-4 py-3 mb-2">
                        <p className="font-body text-xs text-nebbia/40 leading-relaxed">
                            💡 <span className="text-nebbia/60">Per una ricerca più precisa</span>, specifica: fase processuale, tribunale e ruolo del cliente.<br />
                            <span className="text-nebbia/30">Es: "Il mio cliente è imputato per omicidio colposo, fase dibattimentale, Tribunale di Milano"</span>
                        </p>
                    </div>
                )}

                <textarea
                    rows={3}
                    placeholder={
                        documenti.length > 1
                            ? 'Cosa devo cercare in questi documenti? Es. confronta date, importi e scadenze...'
                            : documenti.length === 1
                            ? 'Cosa devo cercare in questo documento? Es. verifica le clausole vessatorie...'
                            : conversazione.length > 0
                                ? 'Approfondisci o fai una nuova domanda...'
                                : 'Es. Il mio cliente è accusato di omicidio colposo...'
                    }
                    value={domanda}
                    onChange={e => setDomanda(e.target.value)}
                    onKeyDown={e => { if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) cerca() }}
                    disabled={cercando}
                    className="w-full bg-petrolio border border-white/10 text-nebbia font-body text-sm px-4 py-3 outline-none focus:border-salvia/50 resize-none placeholder:text-nebbia/25 disabled:opacity-50"
                />

                {RE_PERCORSO_FILE.test(domanda) && (
                    <p className="font-body text-xs text-amber-400/90 flex items-start gap-1.5">
                        <AlertCircle size={11} className="shrink-0 mt-0.5" />
                        Hai scritto il percorso di un file del tuo computer: Lex non può aprirlo. Per fargli leggere il
                        documento, allegalo qui sotto «dal tuo dispositivo» oppure trascinalo in questo riquadro.
                    </p>
                )}

                {/* ── Documenti allegati: effimeri, mai archiviati se non lo si chiede (fino a 5 per domanda) ── */}
                <input
                    ref={fileInputRef}
                    type="file"
                    accept=".pdf,.doc,.docx,.txt"
                    multiple
                    className="hidden"
                    onChange={e => { const files = Array.from(e.target.files ?? []); e.target.value = ''; allegaFile(files) }}
                />

                {documenti.map(doc => {
                    const salvataggio = salvataggi[doc.chiave]
                    return (
                    <div key={doc.chiave} className="bg-petrolio/60 border border-salvia/20 px-3 py-2.5 space-y-1.5">
                        <div className="flex items-start justify-between gap-3">
                            <div className="flex items-start gap-2 min-w-0">
                                <FileText size={13} className="text-salvia shrink-0 mt-0.5" />
                                <div className="min-w-0">
                                    <p className="font-body text-xs text-nebbia/80 truncate">{doc.nome}</p>
                                    <p className="font-body text-xs text-nebbia/35 break-words">
                                        {doc.n_chunk === 1 ? '1 passaggio indicizzato' : `${doc.n_chunk ?? 0} passaggi indicizzati`} · {doc.origine === 'archivio'
                                            ? 'dal tuo archivio'
                                            : 'non archiviato, si cancella dopo 4 ore'}
                                    </p>
                                </div>
                            </div>
                            <button
                                onClick={() => rimuoviDocumento(doc.chiave)}
                                disabled={salvataggio?.fase === 'salvando'}
                                className="p-2 -m-1 text-nebbia/30 hover:text-red-400 transition-colors shrink-0 disabled:opacity-40"
                                title={`Rimuovi «${doc.nome}»`}
                            >
                                <X size={13} />
                            </button>
                        </div>
                        {doc.troncato && (
                            <p className="font-body text-xs text-amber-400/80 flex items-start gap-1.5">
                                <AlertCircle size={11} className="shrink-0 mt-0.5" />
                                Documento molto lungo: analizzata solo la prima parte.
                            </p>
                        )}

                        {/* Salvataggio in archivio (solo per i documenti dal dispositivo) */}
                        {salvataggio?.fase === 'chiedi' && (
                            <div className="flex flex-wrap items-center gap-x-3 gap-y-0 pt-1 border-t border-white/5">
                                <span className="font-body text-xs text-nebbia/55">Vuoi salvarlo nel tuo archivio?</span>
                                <button
                                    onClick={() => chiediCategoria(doc.chiave)}
                                    className="flex items-center gap-1.5 min-h-[36px] font-body text-xs text-oro hover:text-oro/80 transition-colors"
                                >
                                    <Save size={12} /> Salva
                                </button>
                                <button
                                    onClick={() => statoSalvataggio(doc.chiave, null)}
                                    className="min-h-[36px] font-body text-xs text-nebbia/40 hover:text-nebbia/70 transition-colors"
                                >
                                    No, grazie
                                </button>
                            </div>
                        )}
                        {salvataggio?.fase === 'verifica' && (
                            <p className="flex items-center gap-2 pt-2 border-t border-white/5 font-body text-xs text-nebbia/45">
                                <Loader2 size={11} className="animate-spin" /> Controllo lo spazio dell'archivio...
                            </p>
                        )}
                        {(salvataggio?.fase === 'categoria' || salvataggio?.fase === 'salvando') && (
                            <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-white/5">
                                <label htmlFor={`categoria-salvataggio-${doc.chiave}`} className="font-body text-xs text-nebbia/55">Categoria</label>
                                <select
                                    id={`categoria-salvataggio-${doc.chiave}`}
                                    value={salvataggio.categoriaId}
                                    onChange={e => statoSalvataggio(doc.chiave, { ...salvataggio, categoriaId: e.target.value })}
                                    disabled={salvataggio.fase === 'salvando'}
                                    className="min-h-[36px] max-w-full bg-slate border border-white/10 text-nebbia/80 font-body text-xs px-2 py-1.5 outline-none focus:border-oro/40 disabled:opacity-50"
                                >
                                    <option value="">Senza categoria</option>
                                    {salvataggio.categorie.map(c => <option key={c.id} value={c.id}>{c.nome}</option>)}
                                </select>
                                <button
                                    onClick={() => confermaSalvataggio(doc.chiave)}
                                    disabled={salvataggio.fase === 'salvando'}
                                    className="flex items-center gap-1.5 min-h-[36px] px-3 font-body text-xs text-oro border border-oro/30 hover:bg-oro/10 transition-colors disabled:opacity-50"
                                >
                                    {salvataggio.fase === 'salvando'
                                        ? <><Loader2 size={11} className="animate-spin" /> Salvataggio...</>
                                        : <><Check size={12} /> Salva in archivio</>}
                                </button>
                                {salvataggio.fase === 'categoria' && (
                                    <button
                                        onClick={() => statoSalvataggio(doc.chiave, { fase: 'chiedi' })}
                                        className="min-h-[36px] font-body text-xs text-nebbia/40 hover:text-nebbia/70 transition-colors"
                                    >
                                        Annulla
                                    </button>
                                )}
                            </div>
                        )}
                        {salvataggio?.fase === 'salvato' && (
                            <p className="flex flex-wrap items-center gap-x-2 gap-y-1 pt-2 border-t border-white/5 font-body text-xs text-salvia">
                                <span className="flex items-center gap-1.5"><Check size={12} /> Salvato nel tuo archivio · {salvataggio.categoria}</span>
                                <Link to={rottaArchivio(profile?.role)} className="text-oro/80 hover:text-oro transition-colors">Apri l'archivio →</Link>
                            </p>
                        )}
                        {salvataggio?.fase === 'errore' && (
                            <div className="flex flex-wrap items-center gap-x-3 gap-y-1 pt-2 border-t border-white/5">
                                <p className="font-body text-xs text-amber-400/90 flex items-start gap-1.5">
                                    <AlertCircle size={11} className="shrink-0 mt-0.5" /> {salvataggio.messaggio}
                                </p>
                                {salvataggio.acquista && (
                                    <Link to={rottaAcquisti(profile?.role)} className="font-body text-xs text-oro/80 hover:text-oro transition-colors">
                                        {profile?.role === 'user'
                                            ? 'Scopri il Piano Personale →'
                                            : salvataggio.acquista === 'rinnova' ? 'Rinnova il piano →' : 'Acquista spazio →'}
                                    </Link>
                                )}
                                <button
                                    onClick={() => statoSalvataggio(doc.chiave, { fase: 'chiedi' })}
                                    className="min-h-[36px] font-body text-xs text-nebbia/40 hover:text-nebbia/70 transition-colors"
                                >
                                    Riprova
                                </button>
                            </div>
                        )}
                    </div>
                    )
                })}

                {/* 13-12-2026: con più documenti lunghi, il consiglio di procedere una domanda alla volta */}
                {serveConsiglioAllegati(documenti) && (
                    <p className="font-body text-xs text-oro/75 flex items-start gap-1.5 leading-relaxed">
                        <Sparkles size={11} className="shrink-0 mt-0.5" />
                        {CONSIGLIO_ALLEGATI}
                    </p>
                )}

                {/* Documenti in lettura, uno alla volta: intanto la domanda aspetta */}
                {inLettura.map((v, i) => (
                    <p key={v.chiave} className="flex items-center gap-2 min-h-[40px] min-w-0 font-body text-xs text-oro/80">
                        {i === 0
                            ? <span className="animate-spin w-3 h-3 border-2 border-oro border-t-transparent rounded-full shrink-0" />
                            : <FileText size={12} className="shrink-0 text-oro/50" />}
                        <span className="truncate">{i === 0 ? `Lettura di «${v.nome}»...` : `In attesa: «${v.nome}»`}</span>
                    </p>
                ))}

                {documenti.length + inLettura.length < MAX_DOCUMENTI_PER_DOMANDA ? (
                    <div className="flex flex-wrap items-center gap-x-3 gap-y-0">
                        <span className="flex items-center gap-1.5 font-body text-xs text-nebbia/45">
                            <Plus size={12} />
                            {documenti.length + inLettura.length === 0
                                ? <span>Allega fino a {MAX_DOCUMENTI_PER_DOMANDA} documenti da analizzare<span className="hidden sm:inline">, anche trascinandoli qui</span>:</span>
                                : <span>Allega un altro documento<span className="hidden sm:inline">, anche trascinandolo qui</span>:</span>}
                        </span>
                        <button
                            onClick={() => setPickerArchivio(true)}
                            disabled={cercando}
                            className="flex items-center gap-1.5 min-h-[40px] font-body text-xs text-oro/80 hover:text-oro transition-colors disabled:opacity-40"
                        >
                            <FolderOpen size={12} /> dal tuo archivio
                        </button>
                        <span className="font-body text-xs text-nebbia/20" aria-hidden="true">·</span>
                        <button
                            onClick={() => fileInputRef.current?.click()}
                            disabled={cercando}
                            className="flex items-center gap-1.5 min-h-[40px] font-body text-xs text-oro/80 hover:text-oro transition-colors disabled:opacity-40"
                        >
                            <Upload size={12} /> dal tuo dispositivo
                        </button>
                    </div>
                ) : (
                    <p className="flex items-center gap-1.5 min-h-[40px] font-body text-xs text-nebbia/45">
                        <Check size={12} /> Sono allegati {MAX_DOCUMENTI_PER_DOMANDA} documenti, il massimo per una domanda.
                    </p>
                )}

                {notaAllegato && (
                    <p className="font-body text-xs text-amber-400/90 flex items-start gap-1.5">
                        <AlertCircle size={11} className="shrink-0 mt-0.5" />{notaAllegato}
                    </p>
                )}

                {erroriDoc.map((testo, i) => (
                    <p key={i} className="font-body text-xs text-red-400 flex items-start gap-1.5 break-words">
                        <AlertCircle size={11} className="shrink-0 mt-0.5" />{testo}
                    </p>
                ))}

                {errore && errore !== 'crediti_esauriti' && (
                    <p className="font-body text-xs text-red-400 flex items-center gap-1.5">
                        <AlertCircle size={11} />{errore}
                    </p>
                )}
                {errore === 'crediti_esauriti' && (
                    <div className="flex flex-wrap items-center justify-between gap-3 p-3 bg-oro/5 border border-oro/20">
                        <div className="flex items-center gap-2">
                            <AlertCircle size={13} className="text-oro shrink-0" />
                            <p className="font-body text-xs text-nebbia/60">Crediti Lex esauriti.</p>
                        </div>
                        <button
                            onClick={() => setLampo({ aperto: true, motivo: 'esauriti' })}
                            className="flex items-center gap-1.5 min-h-[36px] font-body text-xs text-oro border border-oro/30 px-3 py-1.5 hover:bg-oro/10 transition-colors whitespace-nowrap"
                        >
                            <Zap size={12} /> Continua con il Pacchetto Lampo
                        </button>
                    </div>
                )}
                {ultimaUsata && !errore && !cercando && (
                    <div className="flex flex-wrap items-center justify-between gap-3 p-3 bg-oro/5 border border-oro/20">
                        <p className="font-body text-xs text-nebbia/60">
                            Hai usato l'ultima ricerca disponibile. Per continuare c'è il Pacchetto Lampo.
                        </p>
                        <button
                            onClick={() => setLampo({ aperto: true, motivo: 'ultimo' })}
                            className="flex items-center gap-1.5 min-h-[36px] font-body text-xs text-oro border border-oro/30 px-3 py-1.5 hover:bg-oro/10 transition-colors whitespace-nowrap"
                        >
                            <Zap size={12} /> Continua la ricerca
                        </button>
                    </div>
                )}
                {ritornoLampo === 'attesa' && (
                    <div className="flex items-center gap-2 p-3 bg-salvia/5 border border-salvia/20">
                        <Loader2 size={13} className="animate-spin text-salvia shrink-0" />
                        <p className="font-body text-xs text-nebbia/70">Pagamento ricevuto: sto aggiungendo le tue ricerche...</p>
                    </div>
                )}
                {ritornoLampo === 'arrivati' && (
                    <div className="flex items-center gap-2 p-3 bg-salvia/10 border border-salvia/25">
                        <Sparkles size={13} className="text-salvia shrink-0" />
                        <p className="font-body text-xs text-salvia">
                            Fatto: hai {crediti} {crediti === 1 ? 'ricerca' : 'ricerche'}. Premi il pulsante qui sotto per continuare.
                        </p>
                    </div>
                )}
                {ritornoLampo === 'lento' && (
                    <div className="flex items-center gap-2 p-3 bg-amber-400/5 border border-amber-400/20">
                        <AlertCircle size={13} className="text-amber-400 shrink-0" />
                        <p className="font-body text-xs text-nebbia/70">
                            Il pagamento è andato a buon fine ma le ricerche non sono ancora arrivate. Ricarica la pagina tra un minuto.
                        </p>
                    </div>
                )}
                {ritornoLampo === 'annullato' && (
                    <p className="font-body text-xs text-nebbia/40">Pagamento annullato: nessun addebito.</p>
                )}

                <button
                    onClick={() => cerca()}
                    disabled={cercando || caricandoDoc || !domanda.trim()}
                    className="flex items-center justify-center gap-2 w-full py-2.5 bg-salvia/10 border border-salvia/30 text-salvia font-body text-sm hover:bg-salvia/20 transition-colors disabled:opacity-40"
                >
                    {cercando
                        ? <><span className="animate-spin w-4 h-4 border-2 border-salvia border-t-transparent rounded-full" /> Lex sta lavorando...</>
                        : <><Sparkles size={13} /> {conversazione.length > 0 ? 'Continua conversazione' : 'Cerca con Lex'}</>
                    }
                </button>

                {/* Avvertenze in fondo al riquadro (24/09/2026): la conversazione resta
                    solo se la si salva, e Lex puo' sbagliare. */}
                <div className="pt-1 space-y-0.5 text-center">
                    <p className="font-body text-xs text-nebbia/35 leading-relaxed">
                        Salva questa conversazione con un'etichetta per non perderla: puoi tenere in memoria solo ciò che salvi.
                    </p>
                    <p className="font-body text-xs text-nebbia/35 leading-relaxed">
                        Lex è un'AI e potrebbe commettere errori.
                    </p>
                </div>
            </div>

            <ScegliDaArchivio
                aperto={pickerArchivio}
                onChiudi={() => setPickerArchivio(false)}
                onScegli={allegaDaArchivio}
                titolareId={titolareArchivio}
                userId={profile?.id}
                rottaArchivio={rottaArchivio(profile?.role)}
            />
            <PacchettoLampo
                aperto={lampo.aperto}
                motivo={lampo.motivo}
                onChiudi={() => setLampo(l => ({ ...l, aperto: false }))}
                primaDiPagare={() => salvaRicercaInSospeso({
                    domanda,
                    conversazione,
                    messaggi: messaggi ?? [],
                    clientConversationId,
                })}
            />
        </div>
    )
}

// ═══════════════════════════════════════════════════════════════
// DIZIONARIO (24-11-2026) — ricerca «Codici»
// Chi scrive «affitto» cerca la locazione, ma la ricerca per parole non lo porta all'art. 1571 c.c.
// dizionario_espandi(q) dà le voci la cui parola comune compare nella ricerca, con gli articoli
// collegati; la pagina le mostra prima dei risultati di sempre, che non cambiano. Sulle 45 prove
// con parole comuni l'articolo giusto c'era 11 volte; con le voci in cima 42, sempre fra i primi 10.
// Come tutta la Banca Dati, solo per i registrati: tabella e funzione non sono aperte ad anon.
// Mai bloccante: se il dizionario non risponde, resta la ricerca di sempre.
// ═══════════════════════════════════════════════════════════════
async function cercaNelDizionario(q) {
    try {
        const { data: voci, error } = await supabase.rpc('dizionario_espandi', { q })
        if (error || !voci?.length) return []
        const collegati = voci.flatMap(v => (Array.isArray(v.norme) ? v.norme : []))
        const idsDi = fonte => [...new Set(collegati.filter(n => n.fonte === fonte && n.id).map(n => n.id))]
        const idsNorme = idsDi('norme')
        const idsArchivio = idsDi('norme_archivio')
        const [definizioni, norme, archivio] = await Promise.all([
            supabase.from('dizionario_voci').select('slug, definizione').in('slug', voci.map(v => v.slug)),
            idsNorme.length
                ? supabase.from('norme').select('id, codice, articolo, rubrica, testo').in('id', idsNorme)
                : { data: [] },
            idsArchivio.length
                ? supabase.from('norme_archivio').select('id, tipo_atto, numero_atto, anno_atto, articolo, rubrica, testo').in('id', idsArchivio)
                : { data: [] },
        ])
        const definizione = new Map((definizioni.data ?? []).map(d => [d.slug, d.definizione]))
        const righe = {
            norme: new Map((norme.data ?? []).map(r => [r.id, r])),
            norme_archivio: new Map((archivio.data ?? []).map(r => [r.id, r])),
        }
        return voci.map(v => ({
            voce: v.voce,
            slug: v.slug,
            definizione: definizione.get(v.slug) ?? '',
            // un articolo che non c'è più (codice riscritto) si salta: senza testo non si può aprire
            articoli: (Array.isArray(v.norme) ? v.norme : [])
                .filter(n => righe[n.fonte]?.has(n.id))
                .map(n => {
                    const riga = righe[n.fonte].get(n.id)
                    return { ...riga, fonte: n.fonte, etichetta: n.etichetta || riga.articolo }
                }),
        }))
    } catch {
        return []
    }
}

function RiquadroDizionario({ voci, cerca }) {
    const navigate = useNavigate()
    const [aperto, setAperto] = useState(null)

    function attoLabel(a) {
        const num = a.numero_atto && a.anno_atto ? `${a.numero_atto}/${a.anno_atto}` : (a.numero_atto ?? a.anno_atto ?? '')
        return `${a.tipo_atto ?? ''}${num ? ` ${num}` : ''}`.trim()
    }

    return (
        <div className="bg-slate border border-oro/20">
            <div className="px-4 py-3 border-b border-white/5 flex items-center gap-2">
                <BookOpen size={12} className="text-oro shrink-0" />
                <p className="font-body text-xs text-nebbia/50">Dal dizionario Lexum per "{cerca}"</p>
            </div>
            <div className="divide-y divide-white/5">
                {voci.map(v => (
                    <div key={v.slug} className="p-4 space-y-2">
                        <p className="font-display text-lg text-nebbia first-letter:uppercase break-words">{v.voce}</p>
                        {v.definizione && (
                            <p className="font-body text-sm text-nebbia/70 leading-relaxed break-words">{v.definizione}</p>
                        )}
                        {v.articoli.length > 0 && (
                            <div className="border-t border-white/5 divide-y divide-white/5">
                                {v.articoli.map(a => {
                                    const chiave = `${v.slug}|${a.fonte}|${a.id}`
                                    const archivio = a.fonte === 'norme_archivio'
                                    return (
                                        <div key={chiave}>
                                            <button
                                                type="button"
                                                onClick={() => setAperto(aperto === chiave ? null : chiave)}
                                                className="w-full min-h-[44px] lg:min-h-0 py-2.5 text-left flex items-start justify-between gap-3"
                                            >
                                                <span className="min-w-0 font-body text-sm break-words">
                                                    <span className="text-oro font-medium">{a.etichetta}</span>
                                                    {a.rubrica && <span className="text-nebbia/60"> — {a.rubrica}</span>}
                                                </span>
                                                <ChevronRight size={13} className={`text-nebbia/30 shrink-0 mt-1 transition-transform ${aperto === chiave ? 'rotate-90' : ''}`} />
                                            </button>
                                            {aperto === chiave && (
                                                <div className="pb-3 space-y-3">
                                                    <p className="font-body text-sm text-nebbia/70 whitespace-pre-line leading-relaxed break-words">{a.testo}</p>
                                                    <div className="flex flex-wrap items-center gap-2 [&>div>button]:min-h-[40px] lg:[&>div>button]:min-h-0">
                                                        <AggiungiAPratica
                                                            ricerca={{
                                                                tipo: 'ricerca_manuale',
                                                                domanda: `${a.articolo}${a.rubrica ? ` — ${a.rubrica}` : ''}${archivio ? ` (${attoLabel(a)})` : ''}`,
                                                                testo: a.testo,
                                                                codice: archivio ? null : a.codice
                                                            }}
                                                            variant="compact"
                                                        />
                                                        <AggiungiAEtichetta
                                                            elemento={{ tipo: archivio ? 'norma_archivio' : 'norma', id: a.id }}
                                                            variant="compact"
                                                        />
                                                        <button
                                                            type="button"
                                                            onClick={() => {
                                                                const prefix = window.location.pathname.startsWith('/area') ? '/area' : '/banca-dati'
                                                                navigate(`${prefix}/norma/${a.id}`)
                                                            }}
                                                            className="flex items-center gap-1.5 min-h-[40px] lg:min-h-0 px-2.5 py-1.5 text-nebbia/40 hover:text-oro transition-colors font-body text-xs ml-auto"
                                                        >
                                                            Apri pagina dedicata <ChevronRight size={11} />
                                                        </button>
                                                    </div>
                                                </div>
                                            )}
                                        </div>
                                    )
                                })}
                            </div>
                        )}
                    </div>
                ))}
            </div>
        </div>
    )
}

// ═══════════════════════════════════════════════════════════════
// TAB NORMATIVA (Italiana + UE)
// ═══════════════════════════════════════════════════════════════
function TabNormativa({ datasetFonte, crediti, setCrediti, refreshNoOp, messaggiConversazione, setMessaggiConversazione }) {
    const navigate = useNavigate()
    const [dataset, setDataset] = useState(datasetFonte)
    const config = dataset === 'ue' ? CONFIG_UE : CONFIG_IT

    const [vista, setVista] = useState('catalogo')
    const [codiceSelezionato, setCodice] = useState(null)
    const [labelSelezionato, setLabel] = useState('')

    const [codici, setCodici] = useState([])
    const [codiciLabel, setCodiciLabel] = useState({})
    const [loadingCodici, setLoadingCodici] = useState(true)

    const [inputTradGlobale, setInputTradGlobale] = useState('')
    const [cercaTradGlobale, setCercaTradGlobale] = useState('')
    const [normeGlobali, setNormeGlobali] = useState([])
    const [totaleGlobale, setTotaleGlobale] = useState(0)
    const [loadingGlobale, setLoadingGlobale] = useState(false)
    const [articoloApertoGlobale, setArticoloApertoGlobale] = useState(null)
    const [vociDizionario, setVociDizionario] = useState([])

    const [norme, setNorme] = useState([])
    const [loadingNorme, setLoadingNorme] = useState(false)
    const [totaleNorme, setTotaleNorme] = useState(0)
    const [pagina, setPagina] = useState(0)
    const PER_PAGINA = 50
    const [inputTrad, setInputTrad] = useState('')
    const [cercaTrad, setCercaTrad] = useState('')
    const [tab, setTab] = useState('tradizionale')
    const [articoloAperto, setArticoloAperto] = useState(null)

    useEffect(() => {
        setVista('catalogo')
        setCodice(null)
        setLabel('')
        setNorme([]); setTotaleNorme(0)
        setNormeGlobali([]); setTotaleGlobale(0)
        setVociDizionario([])
        setInputTrad(''); setCercaTrad('')
        setInputTradGlobale(''); setCercaTradGlobale('')
        setPagina(0)
        setArticoloAperto(null); setArticoloApertoGlobale(null)
        setTab('tradizionale')
        caricaCodici()
    }, [dataset])

    useEffect(() => {
        if (vista === 'codice' && codiceSelezionato) caricaNorme()
    }, [codiceSelezionato, cercaTrad, pagina])

    async function caricaCodici() {
        setLoadingCodici(true)
        try {
            const { data: labelData } = await supabase.from(config.tabellaLabel).select('codice, label')
            const mappa = {}
            for (const r of labelData ?? []) mappa[r.codice] = r.label
            setCodiciLabel(mappa)
            const { data } = await supabase.rpc(config.rpcStats)
            setCodici(data ?? [])
        } finally { setLoadingCodici(false) }
    }

    async function avviaRicercaGlobale() {
        if (!inputTradGlobale.trim()) return
        setCercaTradGlobale(inputTradGlobale)
        setLoadingGlobale(true)
        setArticoloApertoGlobale(null)
        setVociDizionario([])
        try {
            const campiSelect = dataset === 'ue'
                ? 'id, articolo, rubrica, testo, tipo_elemento, tipo_atto, numero_atto, anno_atto, titolo_breve, celex, categorie_lex'
                : 'id, codice, articolo, rubrica, testo'

            let q = supabase.from(config.tabella).select(campiSelect, { count: 'exact' })
            if (dataset === 'ue') q = q.eq('vigente', true)

            const filtroOr = config.campiRicerca.map(c => `${c}.ilike.%${inputTradGlobale}%`).join(',')
            q = q.or(filtroOr)
            q = dataset === 'ue' ? q.order('celex').order('articolo') : q.order('codice').order('articolo')

            // il dizionario parte con la ricerca di sempre e arriva con lei, così la pagina non salta
            const dizionario = dataset === 'it' ? cercaNelDizionario(inputTradGlobale) : Promise.resolve([])
            const [{ data, count }, voci] = await Promise.all([q.limit(50), dizionario])
            setNormeGlobali(data ?? [])
            setTotaleGlobale(count ?? 0)
            setVociDizionario(voci)
            logRicercaBancaDati({ query: inputTradGlobale, ambito: dataset, risultati: count ?? 0 })
        } finally { setLoadingGlobale(false) }
    }

    async function caricaNorme() {
        setLoadingNorme(true)
        try {
            const campiSelect = dataset === 'ue'
                ? 'id, articolo, rubrica, testo, tipo_elemento, tipo_atto, numero_atto, anno_atto, titolo_breve, celex'
                : 'id, articolo, rubrica, testo'

            let q = supabase.from(config.tabella).select(campiSelect, { count: 'exact' })

            if (dataset === 'ue') {
                q = q.contains('categorie_lex', [codiceSelezionato]).eq('vigente', true)
                q = q.order('celex').order('articolo')
            } else {
                q = q.eq('codice', codiceSelezionato)
                q = q.order('articolo')
            }

            q = q.range(pagina * PER_PAGINA, (pagina + 1) * PER_PAGINA - 1)

            if (cercaTrad.trim()) {
                const filtroOr = config.campiRicerca.map(c => `${c}.ilike.%${cercaTrad}%`).join(',')
                q = q.or(filtroOr)
            }

            const { data, count } = await q
            setNorme(data ?? [])
            setTotaleNorme(count ?? 0)
            // solo alla prima pagina: la paginazione non è una nuova ricerca
            if (cercaTrad.trim() && pagina === 0) {
                logRicercaBancaDati({ query: cercaTrad, ambito: dataset, codice: codiceSelezionato, risultati: count ?? 0 })
            }
        } finally { setLoadingNorme(false) }
    }

    function apriCodice(codice) {
        setCodice(codice)
        setLabel(codiciLabel[codice] ?? codice)
        setVista('codice')
        setInputTrad(''); setCercaTrad('')
        setPagina(0); setArticoloAperto(null)
        setTab('tradizionale')
    }

    function tornaAlCatalogo() { setVista('catalogo'); setCodice(null) }
    function avviaRicercaTrad() { setPagina(0); setCercaTrad(inputTrad); setArticoloAperto(null) }

    function evidenziaTesto(testo, cerca) {
        if (!cerca.trim() || !testo) return ''
        const idx = testo.toLowerCase().indexOf(cerca.toLowerCase())
        if (idx === -1) return testo.slice(0, 150) + '...'
        const start = Math.max(0, idx - 80)
        const end = Math.min(testo.length, idx + cerca.length + 80)
        return (start > 0 ? '...' : '') + testo.slice(start, end) + (end < testo.length ? '...' : '')
    }

    function evidenziaParola(testo, cerca) {
        const safe = escapeHtml(testo ?? '')
        if (!cerca?.trim() || !testo) return safe
        const regex = new RegExp(`(${cerca.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')})`, 'gi')
        return safe.replace(regex, '<mark class="bg-oro/30 text-nebbia rounded px-0.5">$1</mark>')
    }

    function docLabel(n) {
        if (!n.tipo_atto) return ''
        const num = n.numero_atto && n.anno_atto ? `${n.numero_atto}/${n.anno_atto}` : (n.numero_atto ?? n.anno_atto ?? '')
        return `${n.tipo_atto}${num ? ` ${num}` : ''}`
    }

    function BadgeTipoElemento({ tipo }) {
        if (!tipo || tipo === 'articolo') return null
        return (
            <span className="ml-2 font-body text-xs text-salvia/70 border border-salvia/20 px-1.5 py-0.5 uppercase tracking-wider">
                {tipo}
            </span>
        )
    }

    const pagine = Math.ceil(totaleNorme / PER_PAGINA)

    return (
        <div className="space-y-5">
            {vista === 'catalogo' && (
                <>
                    <div className="flex flex-col sm:flex-row gap-2">
                        <div className="relative flex-1">
                            <Search size={13} className="absolute left-3 top-1/2 -translate-y-1/2 text-nebbia/30" />
                            <input
                                placeholder={config.placeholderGlobale}
                                value={inputTradGlobale}
                                onChange={e => setInputTradGlobale(e.target.value)}
                                onKeyDown={e => { if (e.key === 'Enter') avviaRicercaGlobale() }}
                                className="w-full bg-slate border border-oro/50 text-nebbia font-body text-sm pl-9 pr-4 py-2.5 outline-none focus:border-oro/60 placeholder:text-nebbia/25"
                            />
                        </div>
                        <button onClick={avviaRicercaGlobale} className="flex items-center justify-center gap-2 w-full sm:w-auto px-4 py-2.5 bg-oro/10 border border-oro/30 text-oro font-body text-sm hover:bg-oro/20 transition-colors">
                            <Search size={13} /> Cerca
                        </button>
                    </div>

                    {loadingGlobale && (
                        <div className="flex items-center justify-center py-8">
                            <span className="animate-spin w-5 h-5 border-2 border-oro border-t-transparent rounded-full" />
                        </div>
                    )}

                    {!loadingGlobale && vociDizionario.length > 0 && (
                        <RiquadroDizionario voci={vociDizionario} cerca={cercaTradGlobale} />
                    )}

                    {!loadingGlobale && cercaTradGlobale && normeGlobali.length === 0 && (
                        <p className="font-body text-sm text-nebbia/30 text-center py-8">Nessun risultato per "{cercaTradGlobale}"</p>
                    )}

                    {!loadingGlobale && normeGlobali.length > 0 && (
                        <div className="bg-slate border border-white/5">
                            <div className="px-4 py-3 border-b border-white/5">
                                <p className="font-body text-xs text-nebbia/30">{totaleGlobale} risultati per "{cercaTradGlobale}"</p>
                            </div>

                            {/* Mobile: card al posto della tabella */}
                            <div className="lg:hidden divide-y divide-white/5">
                                {normeGlobali.map(n => (
                                    <div key={`card-${n.id}`} className="p-4 space-y-2">
                                        <button
                                            type="button"
                                            onClick={() => setArticoloApertoGlobale(articoloApertoGlobale?.id === n.id ? null : n)}
                                            className="w-full text-left space-y-1.5"
                                        >
                                            <div className="flex items-start justify-between gap-3">
                                                <p className="font-body text-sm text-oro font-medium break-words">
                                                    {n.articolo}
                                                    {dataset === 'ue' && <BadgeTipoElemento tipo={n.tipo_elemento} />}
                                                </p>
                                                <ChevronRight size={15} className={`text-nebbia/30 shrink-0 mt-0.5 transition-transform ${articoloApertoGlobale?.id === n.id ? 'rotate-90' : ''}`} />
                                            </div>
                                            <p className="font-body text-xs text-nebbia/40 break-words">
                                                {dataset === 'ue' ? docLabel(n) : (codiciLabel[n.codice] ?? n.codice)}
                                            </p>
                                            {dataset === 'ue' && n.titolo_breve && (
                                                <p className="font-body text-xs text-nebbia/30 break-words">{n.titolo_breve}</p>
                                            )}
                                            {n.rubrica && (
                                                <p className="font-body text-sm font-medium text-nebbia/80 break-words" dangerouslySetInnerHTML={{ __html: evidenziaParola(n.rubrica, cercaTradGlobale) }} />
                                            )}
                                            <p className="font-body text-xs text-nebbia/40 line-clamp-3 break-words" dangerouslySetInnerHTML={{ __html: evidenziaParola(evidenziaTesto(n.testo ?? '', cercaTradGlobale), cercaTradGlobale) }} />
                                        </button>

                                        {articoloApertoGlobale?.id === n.id && (
                                            <div className="pt-2 space-y-3 border-t border-white/5">
                                                <p className="font-body text-sm text-nebbia/70 whitespace-pre-line leading-relaxed break-words" dangerouslySetInnerHTML={{ __html: evidenziaParola(n.testo ?? '', cercaTradGlobale) }} />
                                                <div className="flex flex-wrap items-center gap-2 [&>div>button]:min-h-[40px]">
                                                    <AggiungiAPratica
                                                        ricerca={{
                                                            tipo: 'ricerca_manuale',
                                                            domanda: `${n.articolo}${n.rubrica ? ` — ${n.rubrica}` : ''}${dataset === 'ue' ? ` (${docLabel(n)})` : ''}`,
                                                            testo: n.testo,
                                                            codice: dataset === 'ue' ? (n.categorie_lex?.[0] ?? null) : n.codice
                                                        }}
                                                        variant="compact"
                                                    />
                                                    <AggiungiAEtichetta
                                                        elemento={{ tipo: 'norma', id: n.id }}
                                                        variant="compact"
                                                    />
                                                </div>
                                                <button
                                                    type="button"
                                                    onClick={() => {
                                                        const prefix = window.location.pathname.startsWith('/area') ? '/area' : '/banca-dati'
                                                        navigate(`${prefix}/norma/${n.id}`)
                                                    }}
                                                    className="w-full min-h-[40px] flex items-center justify-center gap-1.5 px-3 border border-white/10 text-nebbia/60 hover:text-oro hover:border-oro/30 transition-colors font-body text-xs"
                                                >
                                                    Apri pagina dedicata <ChevronRight size={13} />
                                                </button>
                                            </div>
                                        )}
                                    </div>
                                ))}
                            </div>

                            {/* Desktop: tabella identica a prima (niente overflow: dentro le righe ci sono popover assoluti) */}
                            <div className="hidden lg:block">
                            <table className="w-full">
                                <thead>
                                    <tr className="border-b border-white/5">
                                        <th className="px-4 py-3 text-left font-body text-xs font-medium text-nebbia/30 tracking-widest uppercase">{dataset === 'ue' ? 'Documento' : 'Codice'}</th>
                                        <th className="px-4 py-3 text-left font-body text-xs font-medium text-nebbia/30 tracking-widest uppercase">Articolo</th>
                                        <th className="px-4 py-3 text-left font-body text-xs font-medium text-nebbia/30 tracking-widest uppercase">Rubrica</th>
                                        <th className="px-4 py-3 w-8" />
                                    </tr>
                                </thead>
                                <tbody>
                                    {normeGlobali.map(n => (
                                        <>
                                            <tr key={n.id}
                                                className="border-b border-white/5 hover:bg-petrolio/40 transition-colors cursor-pointer"
                                                onClick={() => setArticoloApertoGlobale(articoloApertoGlobale?.id === n.id ? null : n)}
                                            >
                                                <td className="px-4 py-3">
                                                    {dataset === 'ue' ? (
                                                        <>
                                                            <span className="font-body text-xs text-nebbia/60">{docLabel(n)}</span>
                                                            {n.titolo_breve && <p className="font-body text-xs text-nebbia/30 mt-0.5 truncate max-w-xs">{n.titolo_breve}</p>}
                                                        </>
                                                    ) : (
                                                        <span className="font-body text-xs text-nebbia/40">{codiciLabel[n.codice] ?? n.codice}</span>
                                                    )}
                                                </td>
                                                <td className="px-4 py-3 font-body text-sm text-oro font-medium whitespace-nowrap">
                                                    {n.articolo}
                                                    {dataset === 'ue' && <BadgeTipoElemento tipo={n.tipo_elemento} />}
                                                </td>
                                                <td className="px-4 py-3 font-body text-sm text-nebbia/60 max-w-lg">
                                                    {n.rubrica && <p className="font-medium text-nebbia/80 mb-0.5" dangerouslySetInnerHTML={{ __html: evidenziaParola(n.rubrica, cercaTradGlobale) }} />}
                                                    <p className="text-xs text-nebbia/40 line-clamp-2" dangerouslySetInnerHTML={{ __html: evidenziaParola(evidenziaTesto(n.testo ?? '', cercaTradGlobale), cercaTradGlobale) }} />
                                                </td>
                                                <td className="px-4 py-3">
                                                    <ChevronRight size={13} className={`text-nebbia/20 transition-transform ${articoloApertoGlobale?.id === n.id ? 'rotate-90' : ''}`} />
                                                </td>
                                            </tr>
                                            {articoloApertoGlobale?.id === n.id && (
                                                <tr key={`${n.id}-testo`} className="border-b border-white/5 bg-petrolio/20">
                                                    <td colSpan={4} className="px-4 py-4">
                                                        <p className="font-body text-sm text-nebbia/70 whitespace-pre-line leading-relaxed" dangerouslySetInnerHTML={{ __html: evidenziaParola(n.testo ?? '', cercaTradGlobale) }} />
                                                        <div className="mt-3 flex flex-wrap items-center gap-2">
                                                            <AggiungiAPratica
                                                                ricerca={{
                                                                    tipo: 'ricerca_manuale',
                                                                    domanda: `${n.articolo}${n.rubrica ? ` — ${n.rubrica}` : ''}${dataset === 'ue' ? ` (${docLabel(n)})` : ''}`,
                                                                    testo: n.testo,
                                                                    codice: dataset === 'ue' ? (n.categorie_lex?.[0] ?? null) : n.codice
                                                                }}
                                                                variant="compact"
                                                            />
                                                            <AggiungiAEtichetta
                                                                elemento={{ tipo: 'norma', id: n.id }}
                                                                variant="compact"
                                                            />
                                                            <button
                                                                type="button"
                                                                onClick={(e) => {
                                                                    e.stopPropagation()
                                                                    const prefix = window.location.pathname.startsWith('/area') ? '/area' : '/banca-dati'
                                                                    navigate(`${prefix}/norma/${n.id}`)
                                                                }}
                                                                className="flex items-center gap-1.5 px-2.5 py-1.5 text-nebbia/40 hover:text-oro transition-colors font-body text-xs ml-auto"
                                                            >
                                                                Apri pagina dedicata <ChevronRight size={11} />
                                                            </button>
                                                        </div>
                                                    </td>
                                                </tr>
                                            )}
                                        </>
                                    ))}
                                </tbody>
                            </table>
                            </div>
                        </div>
                    )}

                    {loadingCodici ? (
                        <div className="flex items-center justify-center py-20">
                            <span className="animate-spin w-6 h-6 border-2 border-oro border-t-transparent rounded-full" />
                        </div>
                    ) : (
                        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
                            {codici.map(c => (
                                <button key={c.codice} onClick={() => apriCodice(c.codice)}
                                    className="bg-slate border border-white/5 p-4 text-left hover:border-oro/30 hover:bg-petrolio/60 transition-all group">
                                    <div className="flex items-center justify-between gap-3">
                                        <div className="min-w-0">
                                            <p className="font-body text-sm font-medium text-nebbia group-hover:text-oro transition-colors truncate">{codiciLabel[c.codice] ?? c.codice}</p>
                                        </div>
                                        <ChevronRight size={14} className="text-nebbia/20 group-hover:text-oro/60 transition-colors shrink-0" />
                                    </div>
                                </button>
                            ))}
                        </div>
                    )}
                </>
            )}

            {vista === 'codice' && (
                <div className="space-y-4">
                    <div className="flex items-center justify-between gap-3 flex-wrap">
                        <button onClick={tornaAlCatalogo} className="flex items-center gap-1.5 min-h-[40px] lg:min-h-0 font-body text-xs text-nebbia/40 hover:text-oro transition-colors">
                            <ChevronLeft size={13} /> {dataset === 'ue' ? 'Tutte le categorie' : 'Tutti i codici'}
                        </button>
                        <p className="font-display text-xl text-nebbia">{labelSelezionato}</p>
                    </div>

                    <div className="flex flex-col sm:flex-row gap-2">
                        <div className="relative flex-1">
                            <Search size={13} className="absolute left-3 top-1/2 -translate-y-1/2 text-nebbia/30" />
                            <input
                                placeholder={config.placeholderCategoria}
                                value={inputTrad}
                                onChange={e => setInputTrad(e.target.value)}
                                onKeyDown={e => { if (e.key === 'Enter') avviaRicercaTrad() }}
                                className="w-full bg-slate border border-white/10 text-nebbia font-body text-sm pl-9 pr-4 py-2.5 outline-none focus:border-oro/50 placeholder:text-nebbia/25"
                            />
                        </div>
                        <button onClick={avviaRicercaTrad}
                            className="flex items-center justify-center gap-2 w-full sm:w-auto px-4 py-2.5 bg-oro/10 border border-oro/30 text-oro font-body text-sm hover:bg-oro/20 transition-colors">
                            <Search size={13} /> Cerca
                        </button>
                    </div>

                    {cercaTrad && <p className="font-body text-xs text-nebbia/30">{totaleNorme} risultati per "{cercaTrad}"</p>}

                    <div className="bg-slate border border-white/5">
                        {/* Mobile: card al posto della tabella */}
                        <div className="lg:hidden divide-y divide-white/5">
                            {loadingNorme ? (
                                <div className="px-4 py-20 text-center">
                                    <span className="animate-spin w-6 h-6 border-2 border-oro border-t-transparent rounded-full inline-block" />
                                </div>
                            ) : norme.length === 0 ? (
                                <div className="px-4 py-20 text-center">
                                    <p className="font-body text-sm text-nebbia/30">Nessun articolo trovato</p>
                                </div>
                            ) : norme.map(n => (
                                <div key={`card-${n.id}`} className="p-4 space-y-2">
                                    <button
                                        type="button"
                                        onClick={() => setArticoloAperto(articoloAperto?.id === n.id ? null : n)}
                                        className="w-full text-left space-y-1.5"
                                    >
                                        <div className="flex items-start justify-between gap-3">
                                            <p className="font-body text-sm text-oro font-medium break-words">
                                                {n.articolo}
                                                {dataset === 'ue' && <BadgeTipoElemento tipo={n.tipo_elemento} />}
                                            </p>
                                            <ChevronRight size={15} className={`text-nebbia/30 shrink-0 mt-0.5 transition-transform ${articoloAperto?.id === n.id ? 'rotate-90' : ''}`} />
                                        </div>
                                        {dataset === 'ue' && docLabel(n) && (
                                            <p className="font-body text-xs text-nebbia/30 break-words">{docLabel(n)}</p>
                                        )}
                                        {n.rubrica && (
                                            <p className="font-body text-sm font-medium text-nebbia/80 break-words" dangerouslySetInnerHTML={{ __html: evidenziaParola(n.rubrica, cercaTrad) }} />
                                        )}
                                        {cercaTrad && (
                                            <p className="font-body text-xs text-nebbia/40 line-clamp-3 break-words" dangerouslySetInnerHTML={{ __html: evidenziaParola(evidenziaTesto(n.testo ?? '', cercaTrad), cercaTrad) }} />
                                        )}
                                    </button>

                                    {articoloAperto?.id === n.id && (
                                        <div className="pt-2 space-y-3 border-t border-white/5">
                                            <p className="font-body text-sm text-nebbia/70 whitespace-pre-line leading-relaxed break-words" dangerouslySetInnerHTML={{ __html: evidenziaParola(n.testo ?? '', cercaTrad) }} />
                                            <div className="flex flex-wrap items-center gap-2 [&>div>button]:min-h-[40px]">
                                                <AggiungiAPratica
                                                    ricerca={{
                                                        tipo: 'ricerca_manuale',
                                                        domanda: `${n.articolo}${n.rubrica ? ` — ${n.rubrica}` : ''}${dataset === 'ue' ? ` (${docLabel(n)})` : ''}`,
                                                        testo: n.testo,
                                                        codice: dataset === 'ue' ? (n.categorie_lex?.[0] ?? null) : n.codice
                                                    }}
                                                    variant="compact"
                                                />
                                                <AggiungiAEtichetta
                                                    elemento={{ tipo: 'norma', id: n.id }}
                                                    variant="compact"
                                                />
                                            </div>
                                            <button
                                                type="button"
                                                onClick={() => {
                                                    const prefix = window.location.pathname.startsWith('/area') ? '/area' : '/banca-dati'
                                                    navigate(`${prefix}/norma/${n.id}`)
                                                }}
                                                className="w-full min-h-[40px] flex items-center justify-center gap-1.5 px-3 border border-white/10 text-nebbia/60 hover:text-oro hover:border-oro/30 transition-colors font-body text-xs"
                                            >
                                                Apri pagina dedicata <ChevronRight size={13} />
                                            </button>
                                        </div>
                                    )}
                                </div>
                            ))}
                        </div>

                        {/* Desktop: tabella identica a prima (niente overflow: dentro le righe ci sono popover assoluti) */}
                        <div className="hidden lg:block">
                        <table className="w-full">
                            <thead>
                                <tr className="border-b border-white/5">
                                    <th className="px-4 py-3 text-left font-body text-xs font-medium text-nebbia/30 tracking-widest uppercase">Articolo</th>
                                    <th className="px-4 py-3 text-left font-body text-xs font-medium text-nebbia/30 tracking-widest uppercase">Rubrica / Anteprima</th>
                                    <th className="px-4 py-3 w-8" />
                                </tr>
                            </thead>
                            <tbody>
                                {loadingNorme ? (
                                    <tr><td colSpan={3} className="px-4 py-20 text-center">
                                        <span className="animate-spin w-6 h-6 border-2 border-oro border-t-transparent rounded-full inline-block" />
                                    </td></tr>
                                ) : norme.length === 0 ? (
                                    <tr><td colSpan={3} className="px-4 py-20 text-center">
                                        <p className="font-body text-sm text-nebbia/30">Nessun articolo trovato</p>
                                    </td></tr>
                                ) : norme.map(n => (
                                    <>
                                        <tr key={n.id}
                                            className="border-b border-white/5 hover:bg-petrolio/40 transition-colors cursor-pointer"
                                            onClick={() => setArticoloAperto(articoloAperto?.id === n.id ? null : n)}
                                        >
                                            <td className="px-4 py-3 font-body text-sm text-oro font-medium whitespace-nowrap">
                                                {n.articolo}
                                                {dataset === 'ue' && <BadgeTipoElemento tipo={n.tipo_elemento} />}
                                                {dataset === 'ue' && docLabel(n) && (
                                                    <p className="font-body text-xs text-nebbia/30 mt-1 font-normal">{docLabel(n)}</p>
                                                )}
                                            </td>
                                            <td className="px-4 py-3 font-body text-sm text-nebbia/60 max-w-lg">
                                                {n.rubrica && <p className="font-medium text-nebbia/80 mb-0.5" dangerouslySetInnerHTML={{ __html: evidenziaParola(n.rubrica, cercaTrad) }} />}
                                                {cercaTrad && <p className="text-xs text-nebbia/40 line-clamp-2" dangerouslySetInnerHTML={{ __html: evidenziaParola(evidenziaTesto(n.testo ?? '', cercaTrad), cercaTrad) }} />}
                                            </td>
                                            <td className="px-4 py-3">
                                                <ChevronRight size={13} className={`text-nebbia/20 transition-transform ${articoloAperto?.id === n.id ? 'rotate-90' : ''}`} />
                                            </td>
                                        </tr>
                                        {articoloAperto?.id === n.id && (
                                            <tr key={`${n.id}-testo`} className="border-b border-white/5 bg-petrolio/20">
                                                <td colSpan={3} className="px-4 py-4">
                                                    <p className="font-body text-sm text-nebbia/70 whitespace-pre-line leading-relaxed" dangerouslySetInnerHTML={{ __html: evidenziaParola(n.testo ?? '', cercaTrad) }} />
                                                    <div className="mt-3 flex flex-wrap items-center gap-2">
                                                        <AggiungiAPratica
                                                            ricerca={{
                                                                tipo: 'ricerca_manuale',
                                                                domanda: `${n.articolo}${n.rubrica ? ` — ${n.rubrica}` : ''}${dataset === 'ue' ? ` (${docLabel(n)})` : ''}`,
                                                                testo: n.testo,
                                                                codice: dataset === 'ue' ? (n.categorie_lex?.[0] ?? null) : n.codice
                                                            }}
                                                            variant="compact"
                                                        />
                                                        <AggiungiAEtichetta
                                                            elemento={{ tipo: 'norma', id: n.id }}
                                                            variant="compact"
                                                        />
                                                        <button
                                                            type="button"
                                                            onClick={(e) => {
                                                                e.stopPropagation()
                                                                const prefix = window.location.pathname.startsWith('/area') ? '/area' : '/banca-dati'
                                                                navigate(`${prefix}/norma/${n.id}`)
                                                            }}
                                                            className="flex items-center gap-1.5 px-2.5 py-1.5 text-nebbia/40 hover:text-oro transition-colors font-body text-xs ml-auto"
                                                        >
                                                            Apri pagina dedicata <ChevronRight size={11} />
                                                        </button>
                                                    </div>
                                                </td>
                                            </tr>
                                        )}
                                    </>
                                ))}
                            </tbody>
                        </table>
                        </div>
                        {pagine > 1 && (
                            <div className="px-4 py-3 border-t border-white/5 flex items-center justify-between">
                                <p className="font-body text-xs text-nebbia/30">
                                    {pagina * PER_PAGINA + 1}–{Math.min((pagina + 1) * PER_PAGINA, totaleNorme)} di {totaleNorme.toLocaleString()}
                                </p>
                                <div className="flex gap-2">
                                    <button onClick={() => setPagina(p => Math.max(0, p - 1))} disabled={pagina === 0}
                                        className="px-3 py-1.5 min-h-[40px] lg:min-h-0 bg-slate border border-white/10 text-nebbia/50 font-body text-xs hover:text-nebbia transition-colors disabled:opacity-30">← Prev</button>
                                    <button onClick={() => setPagina(p => Math.min(pagine - 1, p + 1))} disabled={pagina >= pagine - 1}
                                        className="px-3 py-1.5 min-h-[40px] lg:min-h-0 bg-slate border border-white/10 text-nebbia/50 font-body text-xs hover:text-nebbia transition-colors disabled:opacity-30">Next →</button>
                                </div>
                            </div>
                        )}
                    </div>
                </div>
            )}
        </div>
    )
}

// ═══════════════════════════════════════════════════════════════
// GIURISPRUDENZA EUROPEA (eur_lex) — DUE CORTI DIVERSE
//
// La tabella eur_lex ne contiene due che non vanno confuse:
//   · Corte di giustizia UE (Lussemburgo) — interpreta il diritto dell'Unione,
//     si cita per numero di causa (C-311/18), ha un CELEX vero.
//   · Corte europea dei diritti dell'uomo (Strasburgo) — giudica sulla
//     Convenzione EDU, NON e' un organo dell'Unione, si cita per numero di
//     ricorso (43517/09). Il suo celex_id e' un codice interno CEDU_… che non
//     va mai mostrato come CELEX.
// Per questo il catalogo tiene le due corti su due schede separate.
// Porting della sezione gia' esistente su LEXUM CH.
// ═══════════════════════════════════════════════════════════════

// Ordinati per AUTOREVOLEZZA, non per numerosita': la Grande Camera e' la
// pronuncia di vertice, le decisioni sulla ricevibilita' (le piu' numerose)
// non sono precedenti sul merito e stanno in fondo.
const TIPI_CEDU = [
    { v: 'grande_camera', l: 'Grande Camera', d: 'Pronunce di vertice sull\'interpretazione della Convenzione (17 giudici)' },
    { v: 'sentenza_cedu', l: 'Sentenze', d: 'Sentenze di Camera sul merito del ricorso' },
    { v: 'altro_cedu', l: 'Sentenze — altre formazioni', d: 'Comitato e formazioni ridotte, in genere casi ripetitivi' },
    { v: 'parere_cedu', l: 'Pareri consultivi', d: 'Protocollo 16 — autorevoli ma non vincolanti' },
    { v: 'decisione_cedu', l: 'Decisioni sulla ricevibilità', d: 'In larga maggioranza dichiarano il ricorso irricevibile: non sono precedenti sul merito' },
]

function TabGiurisprudenzaEuropea() {
    const navigate = useNavigate()
    // Stesso criterio del resto del file: la rotta segue DOVE si trova l'utente
    // (/area per il cliente, /banca-dati per il professionista), non il ruolo.
    const prefix = window.location.pathname.startsWith('/area') ? '/area' : '/banca-dati'
    const PER_PAGINA_SENT = 50

    // Corte attiva: 'cgue' (Lussemburgo) | 'cedu' (Strasburgo)
    const [corte, setCorte] = useState('cgue')
    const [vista, setVista] = useState('catalogo')   // 'catalogo' | 'lista'
    const [organoSel, setOrganoSel] = useState(null)
    const [tipoCeduSel, setTipoCeduSel] = useState(null)

    const [conteggi, setConteggi] = useState([])
    const [loadingConteggi, setLoadingConteggi] = useState(true)

    const [lista, setLista] = useState([])
    const [totale, setTotale] = useState(0)
    const [loadingLista, setLoadingLista] = useState(false)
    const [pagina, setPagina] = useState(0)
    const [input, setInput] = useState('')
    const [cerca, setCerca] = useState('')
    const [aperta, setAperta] = useState(null)

    // Conteggi dalla vista materializzata (rinfrescata dalla pipeline settimanale)
    useEffect(() => {
        let annullato = false
        async function carica() {
            setLoadingConteggi(true)
            const { data } = await supabase
                .from('conteggi_eu_it')
                .select('sezione, chiave, totale')
            if (annullato) return
            setConteggi(data ?? [])
            setLoadingConteggi(false)
        }
        carica()
        return () => { annullato = true }
    }, [])

    const organiCgue = conteggi
        .filter(c => c.sezione === 'sentenze' && c.chiave !== 'CEDU')
        .sort((a, b) => Number(b.totale) - Number(a.totale))
    const totaleCedu = conteggi.find(c => c.sezione === 'sentenze' && c.chiave === 'CEDU')?.totale ?? 0
    const contaTipoCedu = (v) => conteggi.find(c => c.sezione === 'cedu' && c.chiave === v)?.totale ?? 0

    // Lista: per organo (Lussemburgo) oppure per tipo (Strasburgo)
    useEffect(() => {
        if (vista !== 'lista') return
        let annullato = false
        async function carica() {
            setLoadingLista(true)
            let q = supabase
                .from('eur_lex')
                .select('id, celex_id, ecli, tipo, numero_caso, organo, data_decisione, oggetto, parti, testo_lingua, materia', { count: 'exact' })
            if (corte === 'cedu') {
                q = q.eq('organo', 'CEDU')
                if (tipoCeduSel) q = q.eq('tipo', tipoCeduSel)
            } else {
                q = q.eq('organo', organoSel)
            }
            if (cerca.trim()) {
                q = q.or(`numero_caso.ilike.%${cerca}%,oggetto.ilike.%${cerca}%,parti.ilike.%${cerca}%,ecli.ilike.%${cerca}%`)
            }
            q = q.order('data_decisione', { ascending: false, nullsFirst: false })
                .range(pagina * PER_PAGINA_SENT, (pagina + 1) * PER_PAGINA_SENT - 1)
            const { data, count } = await q
            if (annullato) return
            setLista(data ?? [])
            setTotale(count ?? 0)
            if (cerca.trim() && pagina === 0) {
                logRicercaBancaDati({ query: cerca, ambito: 'giur_eu', codice: corte, risultati: count ?? 0 })
            }
            setLoadingLista(false)
        }
        carica()
        return () => { annullato = true }
    }, [vista, corte, organoSel, tipoCeduSel, cerca, pagina])

    function reset() {
        setPagina(0); setInput(''); setCerca(''); setAperta(null)
    }
    function cambiaCorte(c) {
        if (c === corte) return
        setCorte(c); setVista('catalogo'); setOrganoSel(null); setTipoCeduSel(null); reset()
    }
    function apriOrgano(org) { setOrganoSel(org); setVista('lista'); reset() }
    function apriTipoCedu(tp) { setTipoCeduSel(tp); setVista('lista'); reset() }
    function tornaCatalogo() { setVista('catalogo'); setOrganoSel(null); setTipoCeduSel(null); reset() }

    function evidenzia(testo, q) {
        const safe = escapeHtml(testo ?? '')
        if (!q?.trim() || !testo) return safe
        const re = new RegExp(`(${escapeHtml(q).replace(/[.*+?^${}()|[\]\\]/g, '\\$&')})`, 'gi')
        return safe.replace(re, '<mark class="bg-oro/20 text-oro">$1</mark>')
    }

    const pagine = Math.ceil(totale / PER_PAGINA_SENT)
    const titoloLista = corte === 'cedu'
        ? (TIPI_CEDU.find(t => t.v === tipoCeduSel)?.l ?? 'Corte EDU')
        : organoSel

    return (
        <div className="space-y-5">

            {/* Due corti, due schede: non vanno mai confuse */}
            <div className="flex gap-1 bg-slate border border-white/5 p-1 w-full lg:w-fit overflow-x-auto">
                <button onClick={() => cambiaCorte('cgue')}
                    className={`shrink-0 whitespace-nowrap min-h-[44px] lg:min-h-0 px-4 py-1.5 font-body text-xs transition-colors ${corte === 'cgue' ? 'bg-oro/10 text-oro border border-oro/30' : 'text-nebbia/40 hover:text-nebbia border border-transparent'}`}>
                    Corte di giustizia UE
                </button>
                <button onClick={() => cambiaCorte('cedu')}
                    className={`shrink-0 whitespace-nowrap min-h-[44px] lg:min-h-0 px-4 py-1.5 font-body text-xs transition-colors ${corte === 'cedu' ? 'bg-oro/10 text-oro border border-oro/30' : 'text-nebbia/40 hover:text-nebbia border border-transparent'}`}>
                    Corte EDU
                </button>
            </div>

            {/* Nota istituzionale: la differenza che conta per un avvocato italiano */}
            <div className="bg-petrolio/40 border border-white/5 px-4 py-2.5 flex items-start gap-2.5">
                <Scale size={12} className="text-salvia shrink-0 mt-0.5" />
                <p className="font-body text-xs text-nebbia/50 leading-relaxed">
                    {corte === 'cedu' ? (
                        <>
                            <strong className="text-nebbia/75">Corte europea dei diritti dell'uomo</strong> (Strasburgo, Consiglio d'Europa).
                            Non è un organo dell'Unione europea: giudica sulla Convenzione EDU, che vincola l'Italia come norma
                            interposta ex art. 117 co. 1 Cost. Il giudice non disapplica la norma interna contrastante — solleva
                            questione di legittimità costituzionale. Si cita per numero di ricorso.
                        </>
                    ) : (
                        <>
                            <strong className="text-nebbia/75">Corte di giustizia dell'Unione europea</strong> (Lussemburgo).
                            Interpreta il diritto dell'Unione: la sua giurisprudenza rileva per il rinvio pregiudiziale e per la
                            disapplicazione del diritto interno contrastante. Si cita per numero di causa.
                        </>
                    )}
                </p>
            </div>

            {/* ── CATALOGO ── */}
            {vista === 'catalogo' && (
                loadingConteggi ? (
                    <div className="flex items-center justify-center py-20">
                        <span className="animate-spin w-6 h-6 border-2 border-oro border-t-transparent rounded-full" />
                    </div>
                ) : corte === 'cedu' ? (
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                        {TIPI_CEDU.map(tp => (
                            <button key={tp.v} onClick={() => apriTipoCedu(tp.v)}
                                className="bg-slate border border-white/5 p-5 text-left hover:border-oro/30 hover:bg-petrolio/60 transition-all group">
                                <div className="flex items-start justify-between gap-3">
                                    <div className="min-w-0">
                                        <p className="font-body text-sm font-medium text-nebbia group-hover:text-oro transition-colors leading-snug">{tp.l}</p>
                                        <p className="font-body text-xs text-nebbia/35 mt-1 leading-snug break-words">{tp.d}</p>
                                    </div>
                                    <div className="text-right shrink-0">
                                        <p className="font-body text-xs text-oro/70">{Number(contaTipoCedu(tp.v)).toLocaleString('it-IT')}</p>
                                        <ChevronRight size={15} className="text-nebbia/20 group-hover:text-oro/60 transition-colors ml-auto mt-1" />
                                    </div>
                                </div>
                            </button>
                        ))}
                        <div className="md:col-span-2 px-1">
                            <p className="font-body text-xs text-nebbia/30">
                                {Number(totaleCedu).toLocaleString('it-IT')} pronunce complessive, dal 1955 a oggi. Fonte: HUDOC — Consiglio d'Europa.
                                La maggior parte è in inglese e francese: sono le lingue ufficiali della Corte.
                            </p>
                        </div>
                    </div>
                ) : (
                    <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                        {organiCgue.map(c => (
                            <button key={c.chiave} onClick={() => apriOrgano(c.chiave)}
                                className="bg-slate border border-white/5 p-5 text-left hover:border-oro/30 hover:bg-petrolio/60 transition-all group">
                                <div className="flex items-start justify-between gap-3">
                                    <p className="font-body text-sm font-medium text-nebbia group-hover:text-oro transition-colors leading-snug">{c.chiave}</p>
                                    <div className="text-right shrink-0">
                                        <p className="font-body text-xs text-oro/70">{Number(c.totale).toLocaleString('it-IT')}</p>
                                        <ChevronRight size={15} className="text-nebbia/20 group-hover:text-oro/60 transition-colors ml-auto mt-1" />
                                    </div>
                                </div>
                            </button>
                        ))}
                    </div>
                )
            )}

            {/* ── LISTA ── */}
            {vista === 'lista' && (
                <div className="space-y-4">
                    <div className="flex items-center justify-between gap-3 flex-wrap">
                        <button onClick={tornaCatalogo} className="flex items-center gap-1.5 min-h-[40px] lg:min-h-0 font-body text-xs text-nebbia/40 hover:text-oro transition-colors">
                            <ChevronLeft size={13} /> {corte === 'cedu' ? 'Tutte le tipologie' : 'Tutti gli organi'}
                        </button>
                        <p className="font-display text-lg text-nebbia text-right">{titoloLista}</p>
                    </div>

                    <div className="flex flex-col sm:flex-row gap-2">
                        <div className="relative flex-1">
                            <Search size={13} className="absolute left-3 top-1/2 -translate-y-1/2 text-nebbia/30" />
                            <input
                                placeholder={corte === 'cedu' ? 'Numero di ricorso, parti, oggetto…' : 'Numero di causa, parti, oggetto…'}
                                value={input}
                                onChange={e => setInput(e.target.value)}
                                onKeyDown={e => { if (e.key === 'Enter') { setPagina(0); setCerca(input) } }}
                                className="w-full bg-slate border border-white/10 text-nebbia font-body text-sm pl-9 pr-4 py-2.5 outline-none focus:border-oro/50 placeholder:text-nebbia/25" />
                        </div>
                        <button onClick={() => { setPagina(0); setCerca(input) }}
                            className="flex items-center justify-center gap-2 w-full sm:w-auto px-4 py-2.5 bg-oro/10 border border-oro/30 text-oro font-body text-sm hover:bg-oro/20 transition-colors">
                            <Search size={13} /> Cerca
                        </button>
                        {cerca && (
                            <button onClick={() => { setInput(''); setCerca(''); setPagina(0) }}
                                className="px-3 py-2.5 text-nebbia/30 hover:text-red-400 transition-colors font-body text-xs flex items-center gap-1">
                                <X size={11} /> Pulisci
                            </button>
                        )}
                    </div>

                    <div className="bg-slate border border-white/5 overflow-x-auto">
                        <table className="w-full">
                            <thead>
                                <tr className="border-b border-white/5">
                                    <th className="px-4 py-3 text-left font-body text-xs font-medium text-nebbia/30 tracking-widest uppercase whitespace-nowrap">
                                        {corte === 'cedu' ? 'Ricorso n.' : 'Causa'}
                                    </th>
                                    <th className="px-4 py-3 text-left font-body text-xs font-medium text-nebbia/30 tracking-widest uppercase">Oggetto / parti</th>
                                    <th className="px-4 py-3 text-left font-body text-xs font-medium text-nebbia/30 tracking-widest uppercase whitespace-nowrap">Data</th>
                                    <th className="px-4 py-3 w-8" />
                                </tr>
                            </thead>
                            <tbody>
                                {loadingLista ? (
                                    <tr><td colSpan={4} className="px-4 py-20 text-center"><span className="animate-spin w-6 h-6 border-2 border-oro border-t-transparent rounded-full inline-block" /></td></tr>
                                ) : lista.length === 0 ? (
                                    <tr><td colSpan={4} className="px-4 py-20 text-center"><p className="font-body text-sm text-nebbia/30">Nessuna pronuncia trovata.</p></td></tr>
                                ) : lista.map(s => (
                                    <Fragment key={s.id}>
                                        <tr className="border-b border-white/5 hover:bg-petrolio/40 transition-colors cursor-pointer"
                                            onClick={() => setAperta(aperta?.id === s.id ? null : s)}>
                                            <td className="px-4 py-3 font-body text-sm text-oro font-medium whitespace-nowrap align-top">
                                                {/* Per Strasburgo mai il celex: e' un codice interno */}
                                                {s.numero_caso || (corte === 'cedu' ? (s.ecli || '—') : (s.celex_id || '—'))}
                                                {s.testo_lingua && s.testo_lingua !== 'it' && (
                                                    <span className="ml-2 font-body text-[10px] text-nebbia/35 border border-white/10 px-1.5 py-0.5 uppercase">{s.testo_lingua}</span>
                                                )}
                                            </td>
                                            <td className="px-4 py-3 font-body text-sm text-nebbia/60 max-w-lg">
                                                <p className="line-clamp-2" dangerouslySetInnerHTML={{ __html: evidenzia(s.oggetto || s.parti || 'Senza oggetto', cerca) }} />
                                            </td>
                                            <td className="px-4 py-3 font-body text-sm text-nebbia/50 whitespace-nowrap align-top">{s.data_decisione ?? '—'}</td>
                                            <td className="px-4 py-3"><ChevronRight size={13} className={`text-nebbia/20 transition-transform ${aperta?.id === s.id ? 'rotate-90' : ''}`} /></td>
                                        </tr>
                                        {aperta?.id === s.id && (
                                            <tr className="border-b border-white/5 bg-petrolio/20">
                                                <td colSpan={4} className="px-4 py-4 space-y-3">
                                                    {s.parti && <div><p className="font-body text-[11px] text-salvia/60 uppercase tracking-wider mb-1">Parti</p><p className="font-body text-sm text-nebbia/70">{s.parti}</p></div>}
                                                    {s.oggetto && <div><p className="font-body text-[11px] text-salvia/60 uppercase tracking-wider mb-1">Oggetto</p><p className="font-body text-sm text-nebbia/70 leading-relaxed line-clamp-6">{s.oggetto}</p></div>}
                                                    {Array.isArray(s.materia) && s.materia.length > 0 && (
                                                        <div className="flex flex-wrap gap-1.5">
                                                            {s.materia.map((m, i) => <span key={i} className="font-body text-[11px] text-salvia/70 bg-salvia/5 border border-salvia/20 px-2 py-0.5">{m}</span>)}
                                                        </div>
                                                    )}
                                                    <button
                                                        onClick={(e) => { e.stopPropagation(); navigate(`${prefix}/eur-lex/${s.id}`) }}
                                                        className="flex items-center gap-2 px-3 py-1.5 bg-oro/10 border border-oro/30 text-oro font-body text-xs hover:bg-oro/20 transition-colors">
                                                        <Eye size={12} /> Apri la pronuncia
                                                    </button>
                                                </td>
                                            </tr>
                                        )}
                                    </Fragment>
                                ))}
                            </tbody>
                        </table>
                    </div>

                    {pagine > 1 && (
                        <div className="flex items-center justify-between gap-3">
                            <p className="font-body text-xs text-nebbia/30">
                                {pagina * PER_PAGINA_SENT + 1}–{Math.min((pagina + 1) * PER_PAGINA_SENT, totale)} di {totale.toLocaleString('it-IT')}
                            </p>
                            <div className="flex gap-2">
                                <button disabled={pagina === 0} onClick={() => { setPagina(p => p - 1); setAperta(null) }}
                                    className="px-3 py-1.5 min-h-[40px] lg:min-h-0 border border-white/10 text-nebbia/60 font-body text-xs disabled:opacity-30 hover:border-oro/30 hover:text-oro transition-colors">
                                    Precedente
                                </button>
                                <button disabled={pagina >= pagine - 1} onClick={() => { setPagina(p => p + 1); setAperta(null) }}
                                    className="px-3 py-1.5 min-h-[40px] lg:min-h-0 border border-white/10 text-nebbia/60 font-body text-xs disabled:opacity-30 hover:border-oro/30 hover:text-oro transition-colors">
                                    Successiva
                                </button>
                            </div>
                        </div>
                    )}
                </div>
            )}
        </div>
    )
}

// ═══════════════════════════════════════════════════════════════
// TAB UE — normativa (norme_ue) + giurisprudenza (eur_lex)
// ═══════════════════════════════════════════════════════════════
function TabUE({ crediti, setCrediti, messaggiConversazione, setMessaggiConversazione }) {
    const [sezione, setSezione] = useState('norme')

    return (
        <div className="space-y-5">
            <div className="flex gap-1 bg-slate border border-white/5 p-1 w-full lg:w-fit overflow-x-auto">
                <button onClick={() => setSezione('norme')}
                    className={`shrink-0 whitespace-nowrap min-h-[44px] lg:min-h-0 px-4 py-1.5 font-body text-xs transition-colors ${sezione === 'norme' ? 'bg-oro/10 text-oro border border-oro/30' : 'text-nebbia/40 hover:text-nebbia border border-transparent'}`}>
                    Normativa
                </button>
                <button onClick={() => setSezione('giurisprudenza')}
                    className={`shrink-0 whitespace-nowrap min-h-[44px] lg:min-h-0 px-4 py-1.5 font-body text-xs transition-colors ${sezione === 'giurisprudenza' ? 'bg-oro/10 text-oro border border-oro/30' : 'text-nebbia/40 hover:text-nebbia border border-transparent'}`}>
                    Giurisprudenza
                </button>
            </div>

            {sezione === 'norme' ? (
                <TabNormativa
                    datasetFonte="ue"
                    crediti={crediti}
                    setCrediti={setCrediti}
                    messaggiConversazione={messaggiConversazione}
                    setMessaggiConversazione={setMessaggiConversazione}
                />
            ) : (
                <TabGiurisprudenzaEuropea />
            )}
        </div>
    )
}

// ═══════════════════════════════════════════════════════════════
// TAB LEGGI E DECRETI (norme_archivio) — NUOVO
// Naviga: tipo_atto → atto specifico → articoli
// Tutto sempre con barra di ricerca globale visibile in alto.
// ═══════════════════════════════════════════════════════════════
function TabLeggiDecreti() {
    const navigate = useNavigate()

    // Vista: 'catalogo' | 'tipo' | 'atto'
    const [vista, setVista] = useState('catalogo')
    const [tipoAttoSelezionato, setTipoAtto] = useState(null)
    const [attoSelezionato, setAtto] = useState(null)

    // Catalogo tipi_atto
    const [tipi, setTipi] = useState([])
    const [loadingTipi, setLoadingTipi] = useState(true)

    // Ricerca globale (sempre visibile)
    const [inputGlobale, setInputGlobale] = useState('')
    const [cercaGlobale, setCercaGlobale] = useState('')
    const [risultatiGlobali, setRisultatiGlobali] = useState([])
    const [totaleGlobale, setTotaleGlobale] = useState(0)
    const [loadingGlobale, setLoadingGlobale] = useState(false)
    const [articoloApertoGlobale, setArticoloApertoGlobale] = useState(null)

    // Vista tipo_atto: lista atti
    const [atti, setAtti] = useState([])
    const [loadingAtti, setLoadingAtti] = useState(false)
    const [paginaAtti, setPaginaAtti] = useState(0)
    const [filtroAnno, setFiltroAnno] = useState('')
    const [inputCercaAtti, setInputCercaAtti] = useState('')
    const [cercaAtti, setCercaAtti] = useState('')
    const PER_PAGINA_ATTI = 50

    // Vista atto: lista articoli
    const [articoli, setArticoli] = useState([])
    const [loadingArticoli, setLoadingArticoli] = useState(false)
    const [paginaArt, setPaginaArt] = useState(0)
    const [inputCercaArt, setInputCercaArt] = useState('')
    const [cercaArt, setCercaArt] = useState('')
    const [articoloAperto, setArticoloAperto] = useState(null)
    const PER_PAGINA_ART = 50

    useEffect(() => {
        caricaTipi()
    }, [])

    useEffect(() => {
        if (vista === 'tipo' && tipoAttoSelezionato) caricaAtti()
    }, [vista, tipoAttoSelezionato, cercaAtti, filtroAnno, paginaAtti])

    useEffect(() => {
        if (vista === 'atto' && attoSelezionato) caricaArticoli()
    }, [vista, attoSelezionato, cercaArt, paginaArt])

    async function caricaTipi() {
        setLoadingTipi(true)
        try {
            const { data } = await supabase.rpc('get_stats_per_tipo_atto')
            setTipi(data ?? [])
        } finally {
            setLoadingTipi(false)
        }
    }

    async function avviaRicercaGlobale() {
        if (!inputGlobale.trim()) return
        setCercaGlobale(inputGlobale)
        setLoadingGlobale(true)
        setArticoloApertoGlobale(null)
        try {
            const filtroCampi = `articolo.ilike.%${inputGlobale}%,rubrica.ilike.%${inputGlobale}%,testo.ilike.%${inputGlobale}%,titolo_doc.ilike.%${inputGlobale}%`
            // Le citazioni tipo «881/1977», «l. 881/1977» o «legge 881 del 1977»
            // non compaiono in nessun campo di testo: numero e anno vivono in
            // numero_atto/anno_atto. Senza questo ramo la L. 881/1977 risultava
            // «mancante» pur essendo in archivio (segnalazione cliente 13/08/2026).
            const cit = inputGlobale.match(/(\d{1,5})\s*(?:\/|\s+del\s+|\s+)(\d{4})\b/)
            const filtroOr = cit
                ? `and(numero_atto.eq.${cit[1]},anno_atto.eq.${cit[2]}),${filtroCampi}`
                : filtroCampi
            const { data, count } = await supabase
                .from('norme_archivio')
                .select('id, urn, tipo_atto, numero_atto, anno_atto, titolo_doc, articolo, rubrica, testo, tipo_elemento', { count: 'exact' })
                // abrogato=false, NON vigente=true: nell'archivio `vigente` marca solo
                // gli atti riallineati dalla pipeline — il 78% degli atti in vigore ce
                // l'ha a false. Filtrando su vigente la L. 881/1977 spariva dal tab.
                .eq('abrogato', false)
                .or(filtroOr)
                .order('tipo_atto')
                .order('anno_atto', { ascending: false })
                .order('articolo')
                .limit(50)
            setRisultatiGlobali(data ?? [])
            logRicercaBancaDati({ query: inputGlobale, ambito: 'archivio', risultati: count ?? (data?.length ?? 0) })
        } finally {
            setLoadingGlobale(false)
        }
    }

    async function caricaAtti() {
        setLoadingAtti(true)
        try {
            // Postgres senza DISTINCT via REST: prendiamo articoli e dedup lato client
            let q = supabase
                .from('norme_archivio')
                .select('tipo_atto, numero_atto, anno_atto, titolo_doc, urn')
                .eq('abrogato', false)
                .eq('tipo_atto', tipoAttoSelezionato)

            if (filtroAnno) q = q.eq('anno_atto', parseInt(filtroAnno))
            if (cercaAtti.trim()) q = q.ilike('titolo_doc', `%${cercaAtti}%`)

            q = q.order('anno_atto', { ascending: false, nullsFirst: false })
                .order('numero_atto', { ascending: false, nullsFirst: false })

            // Range largo per dedup lato client
            q = q.range(paginaAtti * PER_PAGINA_ATTI * 5, paginaAtti * PER_PAGINA_ATTI * 5 + PER_PAGINA_ATTI * 5 - 1)

            const { data } = await q

            const seen = new Set()
            const dedup = []
            for (const row of (data ?? [])) {
                const key = `${row.tipo_atto}|${row.numero_atto ?? ''}|${row.anno_atto ?? ''}`
                if (seen.has(key)) continue
                seen.add(key)
                dedup.push(row)
                if (dedup.length >= PER_PAGINA_ATTI) break
            }

            setAtti(dedup)
        } finally {
            setLoadingAtti(false)
        }
    }

    async function caricaArticoli() {
        setLoadingArticoli(true)
        try {
            let q = supabase
                .from('norme_archivio')
                .select('id, urn, tipo_atto, numero_atto, anno_atto, articolo, rubrica, testo, tipo_elemento, titolo_doc')
                .eq('abrogato', false)
                .eq('tipo_atto', attoSelezionato.tipo_atto)

            if (attoSelezionato.numero_atto) q = q.eq('numero_atto', attoSelezionato.numero_atto)
            if (attoSelezionato.anno_atto) q = q.eq('anno_atto', attoSelezionato.anno_atto)

            if (cercaArt.trim()) {
                q = q.or(`articolo.ilike.%${cercaArt}%,rubrica.ilike.%${cercaArt}%,testo.ilike.%${cercaArt}%`)
            }

            q = q.order('articolo').range(paginaArt * PER_PAGINA_ART, (paginaArt + 1) * PER_PAGINA_ART - 1)

            const { data, count } = await q
            setArticoli(data ?? [])
            setTotaleArticoli(count ?? 0)
        } finally {
            setLoadingArticoli(false)
        }
    }

    function apriTipo(tipo) {
        setTipoAtto(tipo)
        setVista('tipo')
        setInputCercaAtti(''); setCercaAtti('')
        setFiltroAnno('')
        setPaginaAtti(0)
    }

    function apriAtto(atto) {
        setAtto({
            tipo_atto: atto.tipo_atto,
            numero_atto: atto.numero_atto,
            anno_atto: atto.anno_atto,
            titolo_doc: atto.titolo_doc,
        })
        setVista('atto')
        setInputCercaArt(''); setCercaArt('')
        setPaginaArt(0)
        setArticoloAperto(null)
    }

    function tornaAlCatalogo() {
        setVista('catalogo')
        setTipoAtto(null)
        setAtto(null)
    }

    function tornaAlTipo() {
        setVista('tipo')
        setAtto(null)
    }

    function evidenziaTesto(testo, cerca) {
        if (!cerca?.trim() || !testo) return ''
        const idx = testo.toLowerCase().indexOf(cerca.toLowerCase())
        if (idx === -1) return testo.slice(0, 150) + '...'
        const start = Math.max(0, idx - 80)
        const end = Math.min(testo.length, idx + cerca.length + 80)
        return (start > 0 ? '...' : '') + testo.slice(start, end) + (end < testo.length ? '...' : '')
    }

    function evidenziaParola(testo, cerca) {
        const safe = escapeHtml(testo ?? '')
        if (!cerca?.trim() || !testo) return safe
        const regex = new RegExp(`(${cerca.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')})`, 'gi')
        return safe.replace(regex, '<mark class="bg-oro/30 text-nebbia rounded px-0.5">$1</mark>')
    }

    function attoLabel(a) {
        const num = a.numero_atto && a.anno_atto ? `${a.numero_atto}/${a.anno_atto}` : (a.numero_atto ?? a.anno_atto ?? '')
        return `${a.tipo_atto}${num ? ` ${num}` : ''}`
    }

    function BadgeTipoElemento({ tipo }) {
        if (!tipo || tipo === 'articolo') return null
        return (
            <span className="ml-2 font-body text-xs text-salvia/70 border border-salvia/20 px-1.5 py-0.5 uppercase tracking-wider">
                {tipo}
            </span>
        )
    }

    const annoCorrente = new Date().getFullYear()
    const anniOpzioni = Array.from({ length: 80 }, (_, i) => annoCorrente - i)

    return (
        <div className="space-y-5">

            {/* Barra ricerca globale — sempre visibile */}
            <div className="flex flex-col sm:flex-row gap-2">
                <div className="relative flex-1">
                    <Search size={13} className="absolute left-3 top-1/2 -translate-y-1/2 text-nebbia/30" />
                    <input
                        placeholder="Cerca in tutte le leggi e decreti per articolo, rubrica, testo o titolo..."
                        value={inputGlobale}
                        onChange={e => setInputGlobale(e.target.value)}
                        onKeyDown={e => { if (e.key === 'Enter') avviaRicercaGlobale() }}
                        className="w-full bg-slate border border-oro/50 text-nebbia font-body text-sm pl-9 pr-4 py-2.5 outline-none focus:border-oro/60 placeholder:text-nebbia/25"
                    />
                </div>
                <button onClick={avviaRicercaGlobale} className="flex items-center justify-center gap-2 w-full sm:w-auto px-4 py-2.5 bg-oro/10 border border-oro/30 text-oro font-body text-sm hover:bg-oro/20 transition-colors">
                    <Search size={13} /> Cerca
                </button>
            </div>

            {loadingGlobale && (
                <div className="flex items-center justify-center py-8">
                    <span className="animate-spin w-5 h-5 border-2 border-oro border-t-transparent rounded-full" />
                </div>
            )}

            {!loadingGlobale && cercaGlobale && risultatiGlobali.length === 0 && (
                <p className="font-body text-sm text-nebbia/30 text-center py-8">Nessun risultato per "{cercaGlobale}"</p>
            )}

            {!loadingGlobale && risultatiGlobali.length > 0 && (
                <div className="bg-slate border border-white/5">
                    <div className="px-4 py-3 border-b border-white/5 flex items-center justify-between">
                        <p className="font-body text-xs text-nebbia/30">Risultati per "{cercaGlobale}" (max 50)</p>
                        <button
                            onClick={() => { setRisultatiGlobali([]); setCercaGlobale(''); setInputGlobale('') }}
                            className="font-body text-xs text-nebbia/30 hover:text-red-400 transition-colors flex items-center gap-1 min-h-[40px] lg:min-h-0">
                            <X size={11} /> Pulisci
                        </button>
                    </div>
                    {/* Mobile: card al posto della tabella */}
                    <div className="lg:hidden divide-y divide-white/5">
                        {risultatiGlobali.map(n => (
                            <div key={`card-${n.id}`} className="p-4 space-y-2">
                                <button
                                    type="button"
                                    onClick={() => setArticoloApertoGlobale(articoloApertoGlobale?.id === n.id ? null : n)}
                                    className="w-full text-left space-y-1.5"
                                >
                                    <div className="flex items-start justify-between gap-3">
                                        <p className="font-body text-sm text-oro font-medium break-words">
                                            {n.articolo}
                                            <BadgeTipoElemento tipo={n.tipo_elemento} />
                                        </p>
                                        <ChevronRight size={15} className={`text-nebbia/30 shrink-0 mt-0.5 transition-transform ${articoloApertoGlobale?.id === n.id ? 'rotate-90' : ''}`} />
                                    </div>
                                    <p className="font-body text-xs text-nebbia/40 break-words">{attoLabel(n)}</p>
                                    {n.titolo_doc && <p className="font-body text-xs text-nebbia/30 break-words">{n.titolo_doc}</p>}
                                    {n.rubrica && (
                                        <p className="font-body text-sm font-medium text-nebbia/80 break-words" dangerouslySetInnerHTML={{ __html: evidenziaParola(n.rubrica, cercaGlobale) }} />
                                    )}
                                    <p className="font-body text-xs text-nebbia/40 line-clamp-3 break-words" dangerouslySetInnerHTML={{ __html: evidenziaParola(evidenziaTesto(n.testo ?? '', cercaGlobale), cercaGlobale) }} />
                                </button>

                                {articoloApertoGlobale?.id === n.id && (
                                    <div className="pt-2 space-y-3 border-t border-white/5">
                                        <p className="font-body text-sm text-nebbia/70 whitespace-pre-line leading-relaxed break-words" dangerouslySetInnerHTML={{ __html: evidenziaParola(n.testo ?? '', cercaGlobale) }} />
                                        <div className="flex flex-wrap items-center gap-2 [&>div>button]:min-h-[40px]">
                                            <AggiungiAPratica
                                                ricerca={{
                                                    tipo: 'ricerca_manuale',
                                                    domanda: `${n.articolo}${n.rubrica ? ` — ${n.rubrica}` : ''} (${attoLabel(n)})`,
                                                    testo: n.testo,
                                                    codice: null
                                                }}
                                                variant="compact"
                                            />
                                            <AggiungiAEtichetta
                                                elemento={{ tipo: 'norma_archivio', id: n.id }}
                                                variant="compact"
                                            />
                                        </div>
                                        <button
                                            type="button"
                                            onClick={() => {
                                                const prefix = window.location.pathname.startsWith('/area') ? '/area' : '/banca-dati'
                                                navigate(`${prefix}/norma/${n.id}`)
                                            }}
                                            className="w-full min-h-[40px] flex items-center justify-center gap-1.5 px-3 border border-white/10 text-nebbia/60 hover:text-oro hover:border-oro/30 transition-colors font-body text-xs"
                                        >
                                            Apri pagina dedicata <ChevronRight size={13} />
                                        </button>
                                    </div>
                                )}
                            </div>
                        ))}
                    </div>

                    {/* Desktop: tabella identica a prima (niente overflow: dentro le righe ci sono popover assoluti) */}
                    <div className="hidden lg:block">
                    <table className="w-full">
                        <thead>
                            <tr className="border-b border-white/5">
                                <th className="px-4 py-3 text-left font-body text-xs font-medium text-nebbia/30 tracking-widest uppercase">Documento</th>
                                <th className="px-4 py-3 text-left font-body text-xs font-medium text-nebbia/30 tracking-widest uppercase">Articolo</th>
                                <th className="px-4 py-3 text-left font-body text-xs font-medium text-nebbia/30 tracking-widest uppercase">Rubrica / Anteprima</th>
                                <th className="px-4 py-3 w-8" />
                            </tr>
                        </thead>
                        <tbody>
                            {risultatiGlobali.map(n => (
                                <>
                                    <tr key={n.id}
                                        className="border-b border-white/5 hover:bg-petrolio/40 transition-colors cursor-pointer"
                                        onClick={() => setArticoloApertoGlobale(articoloApertoGlobale?.id === n.id ? null : n)}
                                    >
                                        <td className="px-4 py-3">
                                            <span className="font-body text-xs text-nebbia/60">{attoLabel(n)}</span>
                                            {n.titolo_doc && <p className="font-body text-xs text-nebbia/30 mt-0.5 truncate max-w-xs">{n.titolo_doc}</p>}
                                        </td>
                                        <td className="px-4 py-3 font-body text-sm text-oro font-medium whitespace-nowrap">
                                            {n.articolo}
                                            <BadgeTipoElemento tipo={n.tipo_elemento} />
                                        </td>
                                        <td className="px-4 py-3 font-body text-sm text-nebbia/60 max-w-lg">
                                            {n.rubrica && <p className="font-medium text-nebbia/80 mb-0.5" dangerouslySetInnerHTML={{ __html: evidenziaParola(n.rubrica, cercaGlobale) }} />}
                                            <p className="text-xs text-nebbia/40 line-clamp-2" dangerouslySetInnerHTML={{ __html: evidenziaParola(evidenziaTesto(n.testo ?? '', cercaGlobale), cercaGlobale) }} />
                                        </td>
                                        <td className="px-4 py-3">
                                            <ChevronRight size={13} className={`text-nebbia/20 transition-transform ${articoloApertoGlobale?.id === n.id ? 'rotate-90' : ''}`} />
                                        </td>
                                    </tr>
                                    {articoloApertoGlobale?.id === n.id && (
                                        <tr key={`${n.id}-testo`} className="border-b border-white/5 bg-petrolio/20">
                                            <td colSpan={4} className="px-4 py-4">
                                                <p className="font-body text-sm text-nebbia/70 whitespace-pre-line leading-relaxed" dangerouslySetInnerHTML={{ __html: evidenziaParola(n.testo ?? '', cercaGlobale) }} />
                                                <div className="mt-3 flex flex-wrap items-center gap-2">
                                                    <AggiungiAPratica
                                                        ricerca={{
                                                            tipo: 'ricerca_manuale',
                                                            domanda: `${n.articolo}${n.rubrica ? ` — ${n.rubrica}` : ''} (${attoLabel(n)})`,
                                                            testo: n.testo,
                                                            codice: null
                                                        }}
                                                        variant="compact"
                                                    />
                                                    <AggiungiAEtichetta
                                                        elemento={{ tipo: 'norma_archivio', id: n.id }}
                                                        variant="compact"
                                                    />
                                                    <button
                                                        type="button"
                                                        onClick={(e) => {
                                                            e.stopPropagation()
                                                            const prefix = window.location.pathname.startsWith('/area') ? '/area' : '/banca-dati'
                                                            navigate(`${prefix}/norma/${n.id}`)
                                                        }}
                                                        className="flex items-center gap-1.5 px-2.5 py-1.5 text-nebbia/40 hover:text-oro transition-colors font-body text-xs ml-auto"
                                                    >
                                                        Apri pagina dedicata <ChevronRight size={11} />
                                                    </button>
                                                </div>
                                            </td>
                                        </tr>
                                    )}
                                </>
                            ))}
                        </tbody>
                    </table>
                    </div>
                </div>
            )}

            {/* CATALOGO: card per tipo_atto */}
            {vista === 'catalogo' && (
                <>
                    {loadingTipi ? (
                        <div className="flex items-center justify-center py-20">
                            <span className="animate-spin w-6 h-6 border-2 border-oro border-t-transparent rounded-full" />
                        </div>
                    ) : tipi.length === 0 ? (
                        <div className="bg-slate border border-white/5 p-12 text-center">
                            <p className="font-body text-sm text-nebbia/40">Nessun atto disponibile</p>
                        </div>
                    ) : (
                        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
                            {tipi.map(t => (
                                <button key={t.tipo_atto} onClick={() => apriTipo(t.tipo_atto)}
                                    className="bg-slate border border-white/5 p-4 text-left hover:border-oro/30 hover:bg-petrolio/60 transition-all group">
                                    <div className="flex items-center justify-between gap-3">
                                        <div className="min-w-0">
                                            <p className="font-body text-sm font-medium text-nebbia group-hover:text-oro transition-colors truncate">{t.tipo_atto}</p>
                                        </div>
                                        <ChevronRight size={14} className="text-nebbia/20 group-hover:text-oro/60 transition-colors shrink-0" />
                                    </div>
                                </button>
                            ))}
                        </div>
                    )}
                </>
            )}

            {/* VISTA TIPO: lista atti */}
            {vista === 'tipo' && (
                <div className="space-y-4">
                    <div className="flex items-center justify-between gap-3 flex-wrap">
                        <button onClick={tornaAlCatalogo} className="flex items-center gap-1.5 min-h-[40px] lg:min-h-0 font-body text-xs text-nebbia/40 hover:text-oro transition-colors">
                            <ChevronLeft size={13} /> Tutti i tipi di atto
                        </button>
                        <p className="font-display text-xl text-nebbia">{tipoAttoSelezionato}</p>
                    </div>

                    <div className="bg-slate border border-white/5 p-4 space-y-3">
                        <div className="flex flex-col sm:flex-row gap-2">
                            <div className="relative flex-1">
                                <Search size={13} className="absolute left-3 top-1/2 -translate-y-1/2 text-nebbia/30" />
                                <input
                                    placeholder="Cerca in titolo del documento..."
                                    value={inputCercaAtti}
                                    onChange={e => setInputCercaAtti(e.target.value)}
                                    onKeyDown={e => { if (e.key === 'Enter') { setPaginaAtti(0); setCercaAtti(inputCercaAtti) } }}
                                    className="w-full bg-petrolio border border-white/10 text-nebbia font-body text-sm pl-9 pr-4 py-2 outline-none focus:border-oro/50 placeholder:text-nebbia/25"
                                />
                            </div>
                            <button onClick={() => { setPaginaAtti(0); setCercaAtti(inputCercaAtti) }}
                                className="flex items-center justify-center gap-2 w-full sm:w-auto px-4 py-2 bg-oro/10 border border-oro/30 text-oro font-body text-sm hover:bg-oro/20 transition-colors">
                                <Search size={13} /> Cerca
                            </button>
                        </div>

                        <div className="flex flex-wrap items-center gap-3">
                            <div className="flex items-center gap-1.5 text-nebbia/30">
                                <Filter size={12} />
                                <span className="font-body text-xs uppercase tracking-widest">Filtri</span>
                            </div>
                            <select value={filtroAnno} onChange={e => { setPaginaAtti(0); setFiltroAnno(e.target.value) }}
                                className="w-full sm:w-auto bg-petrolio border border-white/10 text-nebbia/60 font-body text-xs px-3 py-2 sm:py-1.5 outline-none focus:border-oro/40">
                                <option value="">Tutti gli anni</option>
                                {anniOpzioni.map(a => <option key={a} value={a}>{a}</option>)}
                            </select>
                            {(filtroAnno || cercaAtti) && (
                                <button onClick={() => {
                                    setFiltroAnno(''); setCercaAtti(''); setInputCercaAtti('')
                                    setPaginaAtti(0)
                                }}
                                    className="font-body text-xs text-nebbia/30 hover:text-red-400 transition-colors flex items-center gap-1 min-h-[40px] lg:min-h-0">
                                    <X size={11} /> Reset
                                </button>
                            )}
                        </div>
                    </div>

                    {loadingAtti ? (
                        <div className="flex items-center justify-center py-16">
                            <span className="animate-spin w-6 h-6 border-2 border-oro border-t-transparent rounded-full" />
                        </div>
                    ) : atti.length === 0 ? (
                        <div className="bg-slate border border-white/5 p-12 text-center">
                            <p className="font-body text-sm text-nebbia/40">Nessun atto trovato con questi filtri</p>
                        </div>
                    ) : (
                        <>
                            <div className="bg-slate border border-white/5">
                                {/* Mobile: card al posto della tabella */}
                                <div className="lg:hidden divide-y divide-white/5">
                                    {atti.map((a, idx) => (
                                        <button
                                            key={`card-${a.tipo_atto}-${a.numero_atto}-${a.anno_atto}-${idx}`}
                                            type="button"
                                            onClick={() => apriAtto(a)}
                                            className="w-full text-left p-4 space-y-1.5 hover:bg-petrolio/40 transition-colors"
                                        >
                                            <div className="flex items-start justify-between gap-3">
                                                <p className="font-body text-sm text-oro font-medium break-words">
                                                    {a.numero_atto && a.anno_atto ? `${a.numero_atto}/${a.anno_atto}` : (a.numero_atto ?? a.anno_atto ?? '—')}
                                                </p>
                                                <ChevronRight size={15} className="text-nebbia/30 shrink-0 mt-0.5" />
                                            </div>
                                            <p className="font-body text-sm text-nebbia/70 leading-snug break-words">
                                                {a.titolo_doc ?? <span className="text-nebbia/30 italic">senza titolo</span>}
                                            </p>
                                        </button>
                                    ))}
                                </div>

                                <div className="hidden lg:block overflow-x-auto">
                                <table className="w-full">
                                    <thead>
                                        <tr className="border-b border-white/5">
                                            <th className="px-4 py-3 text-left font-body text-xs font-medium text-nebbia/30 tracking-widest uppercase">Atto</th>
                                            <th className="px-4 py-3 text-left font-body text-xs font-medium text-nebbia/30 tracking-widest uppercase">Titolo</th>
                                            <th className="px-4 py-3 w-8" />
                                        </tr>
                                    </thead>
                                    <tbody>
                                        {atti.map((a, idx) => (
                                            <tr key={`${a.tipo_atto}-${a.numero_atto}-${a.anno_atto}-${idx}`}
                                                className="border-b border-white/5 hover:bg-petrolio/40 transition-colors cursor-pointer"
                                                onClick={() => apriAtto(a)}>
                                                <td className="px-4 py-3 font-body text-sm text-oro font-medium whitespace-nowrap">
                                                    {a.numero_atto && a.anno_atto ? `${a.numero_atto}/${a.anno_atto}` : (a.numero_atto ?? a.anno_atto ?? '—')}
                                                </td>
                                                <td className="px-4 py-3 font-body text-sm text-nebbia/70 leading-snug">
                                                    {a.titolo_doc ?? <span className="text-nebbia/30 italic">senza titolo</span>}
                                                </td>
                                                <td className="px-4 py-3">
                                                    <ChevronRight size={13} className="text-nebbia/20" />
                                                </td>
                                            </tr>
                                        ))}
                                    </tbody>
                                </table>
                                </div>
                            </div>

                            <div className="flex items-center justify-between bg-slate border border-white/5 px-4 py-3">
                                <p className="font-body text-xs text-nebbia/30">
                                    Pagina {paginaAtti + 1} · {atti.length} atti
                                </p>
                                <div className="flex gap-2">
                                    <button onClick={() => setPaginaAtti(p => Math.max(0, p - 1))} disabled={paginaAtti === 0}
                                        className="px-3 py-1.5 min-h-[40px] lg:min-h-0 bg-petrolio border border-white/10 text-nebbia/50 font-body text-xs hover:text-nebbia transition-colors disabled:opacity-30">← Prev</button>
                                    <button onClick={() => setPaginaAtti(p => p + 1)} disabled={atti.length < PER_PAGINA_ATTI}
                                        className="px-3 py-1.5 min-h-[40px] lg:min-h-0 bg-petrolio border border-white/10 text-nebbia/50 font-body text-xs hover:text-nebbia transition-colors disabled:opacity-30">Next →</button>
                                </div>
                            </div>
                        </>
                    )}
                </div>
            )}

            {/* VISTA ATTO: lista articoli */}
            {vista === 'atto' && attoSelezionato && (
                <div className="space-y-4">
                    <div className="flex items-center justify-between gap-3 flex-wrap">
                        <div className="flex items-center gap-3 flex-wrap">
                            <button onClick={tornaAlCatalogo} className="flex items-center gap-1.5 min-h-[40px] lg:min-h-0 font-body text-xs text-nebbia/40 hover:text-oro transition-colors">
                                <ChevronLeft size={13} /> Tutti i tipi
                            </button>
                            <span className="text-nebbia/20">/</span>
                            <button onClick={tornaAlTipo} className="font-body text-xs text-nebbia/40 hover:text-oro transition-colors">
                                {attoSelezionato.tipo_atto}
                            </button>
                        </div>
                        <p className="font-display text-xl text-nebbia">{attoLabel(attoSelezionato)}</p>
                    </div>
                    {attoSelezionato.titolo_doc && (
                        <p className="font-body text-sm text-nebbia/50 leading-relaxed -mt-2">{attoSelezionato.titolo_doc}</p>
                    )}

                    <div className="flex flex-col sm:flex-row gap-2">
                        <div className="relative flex-1">
                            <Search size={13} className="absolute left-3 top-1/2 -translate-y-1/2 text-nebbia/30" />
                            <input
                                placeholder="Cerca per articolo, rubrica o testo..."
                                value={inputCercaArt}
                                onChange={e => setInputCercaArt(e.target.value)}
                                onKeyDown={e => { if (e.key === 'Enter') { setPaginaArt(0); setCercaArt(inputCercaArt) } }}
                                className="w-full bg-slate border border-white/10 text-nebbia font-body text-sm pl-9 pr-4 py-2.5 outline-none focus:border-oro/50 placeholder:text-nebbia/25"
                            />
                        </div>
                        <button onClick={() => { setPaginaArt(0); setCercaArt(inputCercaArt) }}
                            className="flex items-center justify-center gap-2 w-full sm:w-auto px-4 py-2.5 bg-oro/10 border border-oro/30 text-oro font-body text-sm hover:bg-oro/20 transition-colors">
                            <Search size={13} /> Cerca
                        </button>
                    </div>

                    {cercaArt && <p className="font-body text-xs text-nebbia/30">Risultati per "{cercaArt}"</p>}

                    <div className="bg-slate border border-white/5">
                        {/* Mobile: card al posto della tabella */}
                        <div className="lg:hidden divide-y divide-white/5">
                            {loadingArticoli ? (
                                <div className="px-4 py-20 text-center">
                                    <span className="animate-spin w-6 h-6 border-2 border-oro border-t-transparent rounded-full inline-block" />
                                </div>
                            ) : articoli.length === 0 ? (
                                <div className="px-4 py-20 text-center">
                                    <p className="font-body text-sm text-nebbia/30">Nessun articolo trovato</p>
                                </div>
                            ) : articoli.map(n => (
                                <div key={`card-${n.id}`} className="p-4 space-y-2">
                                    <button
                                        type="button"
                                        onClick={() => setArticoloAperto(articoloAperto?.id === n.id ? null : n)}
                                        className="w-full text-left space-y-1.5"
                                    >
                                        <div className="flex items-start justify-between gap-3">
                                            <p className="font-body text-sm text-oro font-medium break-words">
                                                {n.articolo}
                                                <BadgeTipoElemento tipo={n.tipo_elemento} />
                                            </p>
                                            <ChevronRight size={15} className={`text-nebbia/30 shrink-0 mt-0.5 transition-transform ${articoloAperto?.id === n.id ? 'rotate-90' : ''}`} />
                                        </div>
                                        {n.rubrica && (
                                            <p className="font-body text-sm font-medium text-nebbia/80 break-words" dangerouslySetInnerHTML={{ __html: evidenziaParola(n.rubrica, cercaArt) }} />
                                        )}
                                        {cercaArt && (
                                            <p className="font-body text-xs text-nebbia/40 line-clamp-3 break-words" dangerouslySetInnerHTML={{ __html: evidenziaParola(evidenziaTesto(n.testo ?? '', cercaArt), cercaArt) }} />
                                        )}
                                    </button>

                                    {articoloAperto?.id === n.id && (
                                        <div className="pt-2 space-y-3 border-t border-white/5">
                                            <p className="font-body text-sm text-nebbia/70 whitespace-pre-line leading-relaxed break-words" dangerouslySetInnerHTML={{ __html: evidenziaParola(n.testo ?? '', cercaArt) }} />
                                            <div className="flex flex-wrap items-center gap-2 [&>div>button]:min-h-[40px]">
                                                <AggiungiAPratica
                                                    ricerca={{
                                                        tipo: 'ricerca_manuale',
                                                        domanda: `${n.articolo}${n.rubrica ? ` — ${n.rubrica}` : ''} (${attoLabel(n)})`,
                                                        testo: n.testo,
                                                        codice: null
                                                    }}
                                                    variant="compact"
                                                />
                                                <AggiungiAEtichetta
                                                    elemento={{ tipo: 'norma_archivio', id: n.id }}
                                                    variant="compact"
                                                />
                                            </div>
                                            <button
                                                type="button"
                                                onClick={() => {
                                                    const prefix = window.location.pathname.startsWith('/area') ? '/area' : '/banca-dati'
                                                    navigate(`${prefix}/norma/${n.id}`)
                                                }}
                                                className="w-full min-h-[40px] flex items-center justify-center gap-1.5 px-3 border border-white/10 text-nebbia/60 hover:text-oro hover:border-oro/30 transition-colors font-body text-xs"
                                            >
                                                Apri pagina dedicata <ChevronRight size={13} />
                                            </button>
                                        </div>
                                    )}
                                </div>
                            ))}
                        </div>

                        {/* Desktop: tabella identica a prima (niente overflow: dentro le righe ci sono popover assoluti) */}
                        <div className="hidden lg:block">
                        <table className="w-full">
                            <thead>
                                <tr className="border-b border-white/5">
                                    <th className="px-4 py-3 text-left font-body text-xs font-medium text-nebbia/30 tracking-widest uppercase">Articolo</th>
                                    <th className="px-4 py-3 text-left font-body text-xs font-medium text-nebbia/30 tracking-widest uppercase">Rubrica / Anteprima</th>
                                    <th className="px-4 py-3 w-8" />
                                </tr>
                            </thead>
                            <tbody>
                                {loadingArticoli ? (
                                    <tr><td colSpan={3} className="px-4 py-20 text-center">
                                        <span className="animate-spin w-6 h-6 border-2 border-oro border-t-transparent rounded-full inline-block" />
                                    </td></tr>
                                ) : articoli.length === 0 ? (
                                    <tr><td colSpan={3} className="px-4 py-20 text-center">
                                        <p className="font-body text-sm text-nebbia/30">Nessun articolo trovato</p>
                                    </td></tr>
                                ) : articoli.map(n => (
                                    <>
                                        <tr key={n.id}
                                            className="border-b border-white/5 hover:bg-petrolio/40 transition-colors cursor-pointer"
                                            onClick={() => setArticoloAperto(articoloAperto?.id === n.id ? null : n)}
                                        >
                                            <td className="px-4 py-3 font-body text-sm text-oro font-medium whitespace-nowrap">
                                                {n.articolo}
                                                <BadgeTipoElemento tipo={n.tipo_elemento} />
                                            </td>
                                            <td className="px-4 py-3 font-body text-sm text-nebbia/60 max-w-lg">
                                                {n.rubrica && <p className="font-medium text-nebbia/80 mb-0.5" dangerouslySetInnerHTML={{ __html: evidenziaParola(n.rubrica, cercaArt) }} />}
                                                {cercaArt && <p className="text-xs text-nebbia/40 line-clamp-2" dangerouslySetInnerHTML={{ __html: evidenziaParola(evidenziaTesto(n.testo ?? '', cercaArt), cercaArt) }} />}
                                            </td>
                                            <td className="px-4 py-3">
                                                <ChevronRight size={13} className={`text-nebbia/20 transition-transform ${articoloAperto?.id === n.id ? 'rotate-90' : ''}`} />
                                            </td>
                                        </tr>
                                        {articoloAperto?.id === n.id && (
                                            <tr key={`${n.id}-testo`} className="border-b border-white/5 bg-petrolio/20">
                                                <td colSpan={3} className="px-4 py-4">
                                                    <p className="font-body text-sm text-nebbia/70 whitespace-pre-line leading-relaxed" dangerouslySetInnerHTML={{ __html: evidenziaParola(n.testo ?? '', cercaArt) }} />
                                                    <div className="mt-3 flex flex-wrap items-center gap-2">
                                                        <AggiungiAPratica
                                                            ricerca={{
                                                                tipo: 'ricerca_manuale',
                                                                domanda: `${n.articolo}${n.rubrica ? ` — ${n.rubrica}` : ''} (${attoLabel(n)})`,
                                                                testo: n.testo,
                                                                codice: null
                                                            }}
                                                            variant="compact"
                                                        />
                                                        <AggiungiAEtichetta
                                                            elemento={{ tipo: 'norma_archivio', id: n.id }}
                                                            variant="compact"
                                                        />
                                                        <button
                                                            type="button"
                                                            onClick={(e) => {
                                                                e.stopPropagation()
                                                                const prefix = window.location.pathname.startsWith('/area') ? '/area' : '/banca-dati'
                                                                navigate(`${prefix}/norma/${n.id}`)
                                                            }}
                                                            className="flex items-center gap-1.5 px-2.5 py-1.5 text-nebbia/40 hover:text-oro transition-colors font-body text-xs ml-auto"
                                                        >
                                                            Apri pagina dedicata <ChevronRight size={11} />
                                                        </button>
                                                    </div>
                                                </td>
                                            </tr>
                                        )}
                                    </>
                                ))}
                            </tbody>
                        </table>
                        </div>
                        {(articoli.length >= PER_PAGINA_ART || paginaArt > 0) && (
                            <div className="px-4 py-3 border-t border-white/5 flex items-center justify-between">
                                <p className="font-body text-xs text-nebbia/30">
                                    Pagina {paginaArt + 1} · {articoli.length} articoli
                                </p>
                                <div className="flex gap-2">
                                    <button onClick={() => setPaginaArt(p => Math.max(0, p - 1))} disabled={paginaArt === 0}
                                        className="px-3 py-1.5 min-h-[40px] lg:min-h-0 bg-slate border border-white/10 text-nebbia/50 font-body text-xs hover:text-nebbia transition-colors disabled:opacity-30">← Prev</button>
                                    <button onClick={() => setPaginaArt(p => p + 1)} disabled={articoli.length < PER_PAGINA_ART}
                                        className="px-3 py-1.5 min-h-[40px] lg:min-h-0 bg-slate border border-white/10 text-nebbia/50 font-body text-xs hover:text-nebbia transition-colors disabled:opacity-30">Next →</button>
                                </div>
                            </div>
                        )}
                    </div>
                </div>
            )}
        </div>
    )
}

// ═══════════════════════════════════════════════════════════════
// TAB SENTENZE — sub-tab "Per categoria" + "Per fonte"
// 
// Sostituisci INTERAMENTE la funzione TabSentenze esistente in
// src/pages/avvocato/BancaDati.jsx con questo blocco.
// 
// Le costanti FONTI_MACRO e TAR_LABELS vanno fuori dalla funzione,
// vicino agli altri moduli costanti del file (es. CONFIG_IT/CONFIG_UE).
// ═══════════════════════════════════════════════════════════════


const FONTI_MACRO = [
    {
        key: 'cassazione',
        label: 'Corte di Cassazione',
        descrizione: 'Sezioni civili, penali, costituzionali e Massimario',
        sotto: [
            { v: 'cassazione_civile', l: 'Sezione Civile' },
            { v: 'cassazione_penale', l: 'Sezione Penale' },
            { v: 'cassazione_costituzionale', l: 'Sezione Costituzionale' },
            { v: 'cassazione_relazioni', l: 'Massimario / Relazioni' },
        ],
    },
    {
        key: 'corte_costituzionale',
        label: 'Corte Costituzionale',
        descrizione: 'Sentenze e ordinanze costituzionali',
        sotto: [
            { v: 'corte_costituzionale', l: 'Corte Costituzionale' },
        ],
    },
    {
        key: 'consiglio_stato',
        label: 'Consiglio di Stato',
        descrizione: 'Sezioni giurisdizionali e consultive',
        sotto: [
            { v: 'consiglio_stato', l: 'Consiglio di Stato' },
            { v: 'cds', l: 'CdS — pronunce' },
            { v: 'cds_pareri', l: 'CdS — pareri' },
        ],
    },
    {
        key: 'cgars',
        label: 'CGARS — Sicilia',
        descrizione: 'Consiglio di Giustizia Amministrativa Regione Siciliana',
        sotto: [
            { v: 'cgars', l: 'CGARS — pronunce' },
            { v: 'cgars_pareri', l: 'CGARS — pareri' },
            { v: 'cgagiur', l: 'Sezione giurisdizionale' },
            { v: 'cgacons', l: 'Sezione consultiva' },
        ],
    },
    {
        key: 'corte_conti',
        label: 'Corte dei Conti',
        descrizione: 'Sezioni giurisdizionali e consultive',
        sotto: [
            { v: 'corte_conti', l: 'Corte dei Conti' },
            { v: 'consul', l: 'Sezione consultiva' },
        ],
    },
    {
        key: 'giuri_tributaria_def',
        label: 'Giurisprudenza Tributaria (MEF)',
        descrizione: 'Cassazione tributaria, CGT, ex CTP/CTR storiche, CGUE — Banca Dati MEF',
        sotto: [
            { v: 'cassazione', l: 'Cassazione tributaria' },
            { v: 'cgt_secondo_grado', l: 'CGT — Secondo grado' },
            { v: 'cgt_primo_grado', l: 'CGT — Primo grado' },
            { v: 'altra_giuri', l: 'CTP/CTR storiche e altri organi' },
            { v: 'cgue', l: 'Corte di Giustizia UE' },
            { v: 'corte_appello', l: 'Corte d\'Appello' },
        ],
    },
    {
        key: 'tar',
        label: 'TAR — Tribunali Amministrativi Regionali',
        descrizione: 'Tutti i TAR provinciali italiani',
        richiedeSottoSelezione: true,
        sotto: [
            { v: 'tar_an', l: 'Ancona' },
            { v: 'tar_ao', l: 'Aosta' },
            { v: 'tar_aq', l: "L'Aquila" },
            { v: 'tar_ba', l: 'Bari' },
            { v: 'tar_bo', l: 'Bologna' },
            { v: 'tar_bs', l: 'Brescia' },
            { v: 'tar_bz', l: 'Bolzano' },
            { v: 'tar_ca', l: 'Cagliari' },
            { v: 'tar_cb', l: 'Campobasso' },
            { v: 'tar_ct', l: 'Catania' },
            { v: 'tar_cz', l: 'Catanzaro' },
            { v: 'tar_fi', l: 'Firenze' },
            { v: 'tar_ge', l: 'Genova' },
            { v: 'tar_le', l: 'Lecce' },
            { v: 'tar_lt', l: 'Latina' },
            { v: 'tar_mi', l: 'Milano' },
            { v: 'tar_na', l: 'Napoli' },
            { v: 'tar_pa', l: 'Palermo' },
            { v: 'tar_pe', l: 'Pescara' },
            { v: 'tar_pg', l: 'Perugia' },
            { v: 'tar_pr', l: 'Parma' },
            { v: 'tar_pz', l: 'Potenza' },
            { v: 'tar_rc', l: 'Reggio Calabria' },
            { v: 'tar_rm', l: 'Roma' },
            { v: 'tar_sa', l: 'Salerno' },
            { v: 'tar_tn', l: 'Trento' },
            { v: 'tar_to', l: 'Torino' },
            { v: 'tar_ts', l: 'Trieste' },
            { v: 'tar_ve', l: 'Venezia' },
        ],
    },
]

// Mappa rapida sotto_fonte -> label per rendering tabellare
const SOTTO_FONTE_LABEL = (() => {
    const m = {}
    for (const macro of FONTI_MACRO) {
        for (const s of macro.sotto) m[s.v] = s.l
    }
    return m
})()


// ─── FUNZIONE TabSentenze ───────────────────────────────────────
function TabSentenze() {
    const navigate = useNavigate()

    // Sub-tab principale
    const [subTab, setSubTab] = useState('categoria')   // 'categoria' | 'fonte'

    // ── PER CATEGORIA (esistente) ──
    const [categorieRaggruppate, setCategorieRaggruppate] = useState([])
    const [conteggiPerCategoria, setConteggiPerCategoria] = useState({})

    // ── PER FONTE (nuovo) ──
    // Mappa { macro_fonte: totale } e { sotto_fonte: totale }
    const [conteggiMacroFonte, setConteggiMacroFonte] = useState({})
    const [conteggiSottoFonte, setConteggiSottoFonte] = useState({})
    const [macroFonteSelezionata, setMacroFonteSelezionata] = useState(null)
    const [sottoFonteSelezionataObj, setSottoFonteSelezionataObj] = useState(null)
    const [filtroSottoFonte, setFiltroSottoFonte] = useState('')

    // ── COMUNI ──
    const [organiDisponibili, setOrganiDisponibili] = useState([])
    const [loading, setLoading] = useState(true)

    const [vista, setVista] = useState('catalogo')   // 'catalogo' | 'categoria' | 'catalogo_fonte' | 'fonte'
    const [categoriaSelezionata, setCategoriaSelezionata] = useState(null)

    const [ricerca, setRicerca] = useState('')
    const [ricercaAttiva, setRicercaAttiva] = useState('')
    const [filtroAnno, setFiltroAnno] = useState('')
    const [filtroOrgano, setFiltroOrgano] = useState('')
    const [filtroTipo, setFiltroTipo] = useState('')

    const [risultati, setRisultati] = useState([])
    const [totaleSentenze, setTotaleSentenze] = useState(0)
    const [paginaSentenze, setPaginaSentenze] = useState(0)
    const [loadingRisultati, setLoadingRisultati] = useState(false)


    const PER_PAGINA_SENTENZE = 50

    // ═══════════════════════════════════════════════════════════
    // CARICAMENTO INIZIALE — categorie + conteggi (entrambe le MV)
    // ═══════════════════════════════════════════════════════════
    useEffect(() => {
        async function caricaDatiBase() {
            setLoading(true)

            // 1. Categorie raggruppate per macro_label
            const { data: cat } = await supabase
                .from('codici_lex')
                .select('codice, label, macro_area, macro_label, ordine')
                .order('macro_label').order('ordine')

            const gruppi = {}
            for (const c of cat ?? []) {
                const k = c.macro_label || 'Altro'
                if (!gruppi[k]) gruppi[k] = []
                gruppi[k].push(c)
            }
            setCategorieRaggruppate(Object.entries(gruppi).map(([macro, items]) => ({ macro, items })))

            // 2. Conteggi per categoria — MV precalcolata
            const { data: conteggiCatData } = await supabase
                .from('conteggi_categorie_sentenze')
                .select('codice, totale')
            const conteggiCat = {}
            for (const r of conteggiCatData ?? []) {
                conteggiCat[r.codice] = Number(r.totale)
            }
            setConteggiPerCategoria(conteggiCat)

            const { data: conteggiFontiData } = await supabase
                .from('conteggi_fonti_sentenze')
                .select('sotto_fonte, totale')
            const sottoMap = {}
            for (const r of conteggiFontiData ?? []) {
                sottoMap[r.sotto_fonte] = Number(r.totale)
            }
            const macroMap = {}
            for (const macro of FONTI_MACRO) {
                let totale = 0
                for (const s of macro.sotto) {
                    totale += sottoMap[s.v] ?? 0
                }
                macroMap[macro.key] = totale
            }
            setConteggiMacroFonte(macroMap)
            setConteggiSottoFonte(sottoMap)

            setLoading(false)
        }
        caricaDatiBase()
    }, [])

    // ═══════════════════════════════════════════════════════════
    // RESET PAGINA al cambio filtri
    // ═══════════════════════════════════════════════════════════
    useEffect(() => {
        setPaginaSentenze(0)
    }, [
        categoriaSelezionata?.codice,
        macroFonteSelezionata?.key,
        filtroSottoFonte,
        ricercaAttiva, filtroAnno, filtroOrgano, filtroTipo,
    ])

    // ═══════════════════════════════════════════════════════════
    // CARICA SENTENZE — vista per categoria (esistente)
    // ═══════════════════════════════════════════════════════════
    useEffect(() => {
        if (vista !== 'categoria' || !categoriaSelezionata) return
        caricaSentenzeCategoria()
    }, [vista, categoriaSelezionata, ricercaAttiva, filtroAnno, filtroOrgano, filtroTipo, paginaSentenze])

    async function caricaSentenzeCategoria() {
        setLoadingRisultati(true)

        const PER_PAGINA = PER_PAGINA_SENTENZE
        const offsetStart = paginaSentenze * PER_PAGINA
        const offsetEnd = offsetStart + PER_PAGINA - 1

        try {
            // ── COUNT ──
            let qc = supabase
                .from('giurisprudenza_navigabile')
                .select('id', { count: 'exact', head: true })
                .contains('categorie_lex', [categoriaSelezionata.codice])
                .eq('vigente', true)
            if (filtroAnno) qc = qc.eq('anno', parseInt(filtroAnno))
            if (filtroOrgano) qc = qc.eq('organo_macro', filtroOrgano)
            if (filtroTipo) qc = qc.eq('tipo_provvedimento', filtroTipo)
            if (ricercaAttiva.trim()) {
                qc = qc.or(`oggetto.ilike.%${ricercaAttiva}%,principio_diritto.ilike.%${ricercaAttiva}%`)
            }
            const { count: totale } = await qc
            setTotaleSentenze(totale ?? 0)

            // ── DATA ──
            let q = supabase
                .from('giurisprudenza_navigabile')
                .select('id, fonte, organo, organo_macro, sezione, numero, anno, data_deposito, data_pubblicazione, oggetto, tipo_provvedimento, categorie_lex, principio_diritto')
                .contains('categorie_lex', [categoriaSelezionata.codice])
                .eq('vigente', true)
            if (filtroAnno) q = q.eq('anno', parseInt(filtroAnno))
            if (filtroOrgano) q = q.eq('organo_macro', filtroOrgano)
            if (filtroTipo) q = q.eq('tipo_provvedimento', filtroTipo)
            if (ricercaAttiva.trim()) {
                q = q.or(`oggetto.ilike.%${ricercaAttiva}%,principio_diritto.ilike.%${ricercaAttiva}%`)
            }
            const { data: righe } = await q.order('data_pubblicazione', { ascending: false, nullsFirst: false }).range(offsetStart, offsetEnd)

            let merged = (righe ?? []).map(r => ({ ...r, sorgente: 'giurisprudenza' }))

            merged.sort((a, b) => {
                const dA = a.data_pubblicazione ?? a.data_deposito ?? (a.anno ? `${a.anno}-01-01` : '')
                const dB = b.data_pubblicazione ?? b.data_deposito ?? (b.anno ? `${b.anno}-01-01` : '')
                return dB.localeCompare(dA)
            })
            merged = merged.slice(0, PER_PAGINA)

            setRisultati(merged)

            const organi = new Set()
            for (const r of merged) {
                if (r.organo_macro) organi.add(r.organo_macro)
                else if (r.organo) organi.add(r.organo)
            }
            setOrganiDisponibili([...organi].sort())
        } finally {
            setLoadingRisultati(false)
        }
    }

    // ═══════════════════════════════════════════════════════════
    // CARICA SENTENZE — vista per fonte (NUOVA)
    // ═══════════════════════════════════════════════════════════
    useEffect(() => {
        if (vista !== 'fonte' || !macroFonteSelezionata) return
        caricaSentenzePerFonte()
    }, [vista, macroFonteSelezionata, filtroSottoFonte, ricercaAttiva, filtroAnno, filtroTipo, paginaSentenze])

    async function caricaSentenzePerFonte() {
        setLoadingRisultati(true)

        const PER_PAGINA = PER_PAGINA_SENTENZE
        const offsetStart = paginaSentenze * PER_PAGINA
        const offsetEnd = offsetStart + PER_PAGINA - 1

        // Quali fonti raw filtrare?
        const fontiInScope = filtroSottoFonte
            ? [filtroSottoFonte]
            : macroFonteSelezionata.sotto.map(s => s.v)

        try {
            // ── COUNT ──
            // Se non ci sono filtri attivi (anno/tipo/ricerca), usiamo la MV
            // gia' aggregata: count diretto su giurisprudenza con IN(6 fonti)
            // impiega ~13s e va in timeout PostgREST.
            // Con filtri attivi, fallback al count diretto (operera' su subset piu' piccolo).
            const haFiltri = !!filtroAnno || !!filtroTipo || !!ricercaAttiva.trim()

            if (!haFiltri) {
                const totaleDaMV = fontiInScope.reduce(
                    (acc, f) => acc + (conteggiSottoFonte[f] ?? 0),
                    0
                )
                setTotaleSentenze(totaleDaMV)
            } else {
                let qc = supabase
                    .from('giurisprudenza')
                    .select('id', { count: 'exact', head: true })
                    .in('fonte', fontiInScope)
                    .eq('vigente', true)

                if (filtroAnno) qc = qc.eq('anno', parseInt(filtroAnno))
                if (filtroTipo) qc = qc.eq('tipo_provvedimento', filtroTipo)
                if (ricercaAttiva.trim()) {
                    qc = qc.or(`oggetto.ilike.%${ricercaAttiva}%,principio_diritto.ilike.%${ricercaAttiva}%`)
                }

                const { count } = await qc
                setTotaleSentenze(count ?? 0)
            }

            // ── DATA ──
            let q = supabase
                .from('giurisprudenza')
                .select('id, fonte, organo, sezione, numero, anno, data_deposito, data_pubblicazione, oggetto, tipo_provvedimento, categorie_lex, principio_diritto')
                .in('fonte', fontiInScope)
                .eq('vigente', true)

            if (filtroAnno) q = q.eq('anno', parseInt(filtroAnno))
            if (filtroTipo) q = q.eq('tipo_provvedimento', filtroTipo)
            if (ricercaAttiva.trim()) {
                q = q.or(`oggetto.ilike.%${ricercaAttiva}%,principio_diritto.ilike.%${ricercaAttiva}%`)
            }

            const { data } = await q
                .order('data_pubblicazione', { ascending: false, nullsFirst: false })
                .range(offsetStart, offsetEnd)

            setRisultati((data ?? []).map(r => ({ ...r, sorgente: 'giurisprudenza' })))
        } finally {
            setLoadingRisultati(false)
        }
    }

    // ═══════════════════════════════════════════════════════════
    // NAVIGAZIONE
    // ═══════════════════════════════════════════════════════════
    function apriCategoria(cat) {
        setCategoriaSelezionata(cat)
        setVista('categoria')
        setRicerca(''); setRicercaAttiva('')
        setFiltroAnno(''); setFiltroOrgano(''); setFiltroTipo('')
    }

    function apriMacroFonte(macro) {
        setMacroFonteSelezionata(macro)
        setSottoFonteSelezionataObj(null)
        setFiltroSottoFonte('')
        setRicerca(''); setRicercaAttiva('')
        setFiltroAnno(''); setFiltroTipo('')

        if (macro.richiedeSottoSelezione) {
            setVista('sotto_fonte_grid')
        } else {
            setVista('fonte')
        }
    }

    function apriSottoFonte(sotto) {
        setSottoFonteSelezionataObj(sotto)
        setFiltroSottoFonte(sotto.v)
        setVista('fonte')
        setRicerca(''); setRicercaAttiva('')
        setFiltroAnno(''); setFiltroTipo('')
    }

    function tornaAlCatalogo() {
        if (vista === 'categoria') {
            setVista('catalogo')
            setCategoriaSelezionata(null)
        } else if (vista === 'fonte') {
            if (macroFonteSelezionata?.richiedeSottoSelezione) {
                setVista('sotto_fonte_grid')
                setSottoFonteSelezionataObj(null)
                setFiltroSottoFonte('')
            } else {
                setVista('catalogo_fonte')
                setMacroFonteSelezionata(null)
                setFiltroSottoFonte('')
            }
        } else if (vista === 'sotto_fonte_grid') {
            setVista('catalogo_fonte')
            setMacroFonteSelezionata(null)
        }
        setRisultati([])
    }

    function cambiaSubTab(t) {
        setSubTab(t)
        setVista(t === 'fonte' ? 'catalogo_fonte' : 'catalogo')
        setCategoriaSelezionata(null)
        setMacroFonteSelezionata(null)
        setFiltroSottoFonte('')
        setRisultati([])
    }

    function avviaRicerca() { setRicercaAttiva(ricerca) }

    function titoloSentenza(s) {
        const parti = [s.organo ?? s.organo_macro, s.sezione, s.numero && `n. ${s.numero}`, s.anno].filter(Boolean)
        return parti.join(' \u00b7 ') || 'Sentenza'
    }

    function labelTipoProvvedimento(t) {
        const map = {
            sentenza: 'Sentenza',
            ordinanza: 'Ordinanza',
            ordinanza_interlocutoria: 'Ord. interlocutoria',
            decreto_presidenziale: 'Decreto',
            rassegna: 'Rassegna',
            relazione: 'Relazione',
        }
        return map[t] ?? t
    }

    const TIPI_FILTRO = [
        { v: '', l: 'Tutti i tipi' },
        { v: 'sentenza', l: 'Sentenza' },
        { v: 'ordinanza', l: 'Ordinanza' },
        { v: 'ordinanza_interlocutoria', l: 'Ord. interlocutoria' },
        { v: 'decreto', l: 'Decreto' },
        { v: 'parere', l: 'Parere' },
        { v: 'decisione', l: 'Decisione' },
        { v: 'dispositivo', l: 'Dispositivo' },
        { v: 'decreto_presidenziale', l: 'Decreto presidenziale' },
        { v: 'rassegna', l: 'Rassegna' },
        { v: 'relazione', l: 'Relazione' },
    ]

    // ═══════════════════════════════════════════════════════════
    // RENDER
    // ═══════════════════════════════════════════════════════════
    if (loading) return (
        <div className="flex items-center justify-center py-20">
            <span className="animate-spin w-6 h-6 border-2 border-oro border-t-transparent rounded-full" />
        </div>
    )

    const annoCorrente = new Date().getFullYear()
    const anniOpzioni = Array.from({ length: 20 }, (_, i) => annoCorrente - i)

    return (
        <div className="space-y-5">

            {/* ── SUB-TAB SWITCHER ────────────────────────────────────── */}
            {(vista === 'catalogo' || vista === 'catalogo_fonte') && (
                <div className="flex gap-1 bg-slate border border-white/5 p-1 w-full lg:w-fit overflow-x-auto">
                    <button onClick={() => cambiaSubTab('categoria')}
                        className={`shrink-0 whitespace-nowrap min-h-[44px] lg:min-h-0 flex items-center gap-2 px-3 py-1.5 font-body text-xs transition-colors ${subTab === 'categoria' ? 'bg-salvia/10 text-salvia border border-salvia/30' : 'text-nebbia/40 hover:text-nebbia'}`}>
                        <Scale size={12} /> Per categoria
                    </button>
                    <button onClick={() => cambiaSubTab('fonte')}
                        className={`shrink-0 whitespace-nowrap min-h-[44px] lg:min-h-0 flex items-center gap-2 px-3 py-1.5 font-body text-xs transition-colors ${subTab === 'fonte' ? 'bg-salvia/10 text-salvia border border-salvia/30' : 'text-nebbia/40 hover:text-nebbia'}`}>
                        <Landmark size={12} /> Per fonte
                    </button>
                </div>
            )}

            {/* ── CATALOGO PER CATEGORIA ──────────────────────────────── */}
            {vista === 'catalogo' && (
                <div className="space-y-6">
                    {categorieRaggruppate.map(gruppo => {
                        const categorieConRisultati = gruppo.items.filter(c => (conteggiPerCategoria[c.codice] ?? 0) > 0)
                        if (categorieConRisultati.length === 0) return null

                        return (
                            <div key={gruppo.macro} className="space-y-3">
                                <div className="flex items-center gap-2 border-b border-white/5 pb-2">
                                    <Scale size={13} className="text-oro/60" />
                                    <h3 className="font-display text-base font-medium text-nebbia">{gruppo.macro}</h3>
                                </div>
                                <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
                                    {categorieConRisultati.map(c => (
                                        <button key={c.codice} onClick={() => apriCategoria(c)}
                                            className="bg-slate border border-white/5 p-4 text-left hover:border-oro/30 hover:bg-petrolio/60 transition-all group">
                                            <div className="flex items-center justify-between gap-3">
                                                <div className="min-w-0">
                                                    <p className="font-body text-sm font-medium text-nebbia group-hover:text-oro transition-colors truncate">{c.label}</p>
                                                </div>
                                                <ChevronRight size={14} className="text-nebbia/20 group-hover:text-oro/60 transition-colors shrink-0" />
                                            </div>
                                        </button>
                                    ))}
                                </div>
                            </div>
                        )
                    })}
                </div>
            )}

            {/* ── CATALOGO PER FONTE ──────────────────────────────────── */}
            {vista === 'catalogo_fonte' && (
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                    {FONTI_MACRO.map(macro => {
                        const totale = conteggiMacroFonte[macro.key] ?? 0
                        if (totale === 0) return null
                        return (
                            <button key={macro.key} onClick={() => apriMacroFonte(macro)}
                                className="bg-slate border border-white/5 p-5 text-left hover:border-oro/30 hover:bg-petrolio/60 transition-all group">
                                <div className="flex items-start justify-between gap-3 mb-2">
                                    <div className="flex items-center gap-2">
                                        <Landmark size={14} className="text-oro/60 shrink-0" />
                                        <p className="font-body text-sm font-medium text-nebbia group-hover:text-oro transition-colors">
                                            {macro.label}
                                        </p>
                                    </div>
                                    <ChevronRight size={14} className="text-nebbia/20 group-hover:text-oro/60 transition-colors shrink-0 mt-1" />
                                </div>
                                <p className="font-body text-xs text-nebbia/40 leading-relaxed">{macro.descrizione}</p>
                            </button>
                        )
                    })}
                </div>
            )}

            {/* ── VISTA CATEGORIA (filtri + risultati) ────────────────── */}
            {vista === 'categoria' && categoriaSelezionata && (
                <>
                    <div className="flex items-center justify-between gap-3 flex-wrap">
                        <button onClick={tornaAlCatalogo} className="flex items-center gap-1.5 min-h-[40px] lg:min-h-0 font-body text-xs text-nebbia/40 hover:text-oro transition-colors">
                            <ChevronLeft size={13} /> Tutte le categorie
                        </button>
                        <p className="font-display text-xl text-nebbia">{categoriaSelezionata.label}</p>
                    </div>

                    <div className="bg-slate border border-white/5 p-4 space-y-3">
                        <div className="flex flex-col sm:flex-row gap-2">
                            <div className="relative flex-1">
                                <Search size={13} className="absolute left-3 top-1/2 -translate-y-1/2 text-nebbia/30" />
                                <input
                                    placeholder="Cerca in oggetto e principio di diritto..."
                                    value={ricerca}
                                    onChange={e => setRicerca(e.target.value)}
                                    onKeyDown={e => { if (e.key === 'Enter') avviaRicerca() }}
                                    className="w-full bg-petrolio border border-white/10 text-nebbia font-body text-sm pl-9 pr-4 py-2.5 outline-none focus:border-oro/50 placeholder:text-nebbia/25"
                                />
                            </div>
                            <button onClick={avviaRicerca} className="flex items-center justify-center gap-2 w-full sm:w-auto px-4 py-2.5 bg-oro/10 border border-oro/30 text-oro font-body text-sm hover:bg-oro/20 transition-colors">
                                <Search size={13} /> Cerca
                            </button>
                        </div>

                        <div className="flex flex-wrap items-center gap-3">
                            <div className="flex items-center gap-1.5 text-nebbia/30">
                                <Filter size={12} />
                                <span className="font-body text-xs uppercase tracking-widest">Filtri</span>
                            </div>

                            <select value={filtroAnno} onChange={e => setFiltroAnno(e.target.value)}
                                className="w-full sm:w-auto bg-petrolio border border-white/10 text-nebbia/60 font-body text-xs px-3 py-2 sm:py-1.5 outline-none focus:border-oro/40">
                                <option value="">Tutti gli anni</option>
                                {anniOpzioni.map(a => <option key={a} value={a}>{a}</option>)}
                            </select>

                            <select value={filtroOrgano} onChange={e => setFiltroOrgano(e.target.value)}
                                className="w-full sm:w-auto bg-petrolio border border-white/10 text-nebbia/60 font-body text-xs px-3 py-2 sm:py-1.5 outline-none focus:border-oro/40">
                                <option value="">Tutte le corti</option>
                                {organiDisponibili.map(o => <option key={o} value={o}>{o}</option>)}
                            </select>

                            <select value={filtroTipo} onChange={e => setFiltroTipo(e.target.value)}
                                className="w-full sm:w-auto bg-petrolio border border-white/10 text-nebbia/60 font-body text-xs px-3 py-2 sm:py-1.5 outline-none focus:border-oro/40">
                                {TIPI_FILTRO.map(t => <option key={t.v} value={t.v}>{t.l}</option>)}
                            </select>

                            {(filtroAnno || filtroOrgano || filtroTipo || ricercaAttiva) && (
                                <button onClick={() => {
                                    setFiltroAnno(''); setFiltroOrgano(''); setFiltroTipo('')
                                    setRicerca(''); setRicercaAttiva('')
                                }}
                                    className="font-body text-xs text-nebbia/30 hover:text-red-400 transition-colors flex items-center gap-1 min-h-[40px] lg:min-h-0">
                                    <X size={11} /> Reset
                                </button>
                            )}
                        </div>
                    </div>

                    <BloccoRisultati
                        loadingRisultati={loadingRisultati}
                        risultati={risultati}
                        totale={totaleSentenze}
                        paginaSentenze={paginaSentenze}
                        setPaginaSentenze={setPaginaSentenze}
                        navigate={navigate}
                        titoloSentenza={titoloSentenza}
                        labelTipoProvvedimento={labelTipoProvvedimento}
                        perPagina={PER_PAGINA_SENTENZE}
                    />
                </>
            )}

            {/* ── GRIGLIA SOTTO-FONTI (es. TAR per regione) ───────────── */}
            {vista === 'sotto_fonte_grid' && macroFonteSelezionata && (
                <>
                    <div className="flex items-center justify-between gap-3 flex-wrap">
                        <button onClick={tornaAlCatalogo} className="flex items-center gap-1.5 min-h-[40px] lg:min-h-0 font-body text-xs text-nebbia/40 hover:text-oro transition-colors">
                            <ChevronLeft size={13} /> Tutte le fonti
                        </button>
                        <p className="font-display text-xl text-nebbia">{macroFonteSelezionata.label}</p>
                    </div>
                    <p className="font-body text-sm text-nebbia/40 leading-relaxed">
                        Seleziona un tribunale per consultarne le sentenze.
                    </p>

                    <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-3">
                        {macroFonteSelezionata.sotto
                            .filter(s => (conteggiSottoFonte[s.v] ?? 0) > 0)
                            .sort((a, b) => a.l.localeCompare(b.l, 'it'))
                            .map(s => (
                                <button key={s.v} onClick={() => apriSottoFonte(s)}
                                    className="bg-slate border border-white/5 p-4 text-left hover:border-oro/30 hover:bg-petrolio/60 transition-all group">
                                    <div className="flex items-center justify-between gap-3">
                                        <p className="font-body text-sm font-medium text-nebbia group-hover:text-oro transition-colors truncate">
                                            {s.l}
                                        </p>
                                        <ChevronRight size={14} className="text-nebbia/20 group-hover:text-oro/60 transition-colors shrink-0" />
                                    </div>
                                </button>
                            ))}
                    </div>
                </>
            )}

            {/* ── VISTA FONTE (filtri + risultati) ────────────────────── */}
            {vista === 'fonte' && macroFonteSelezionata && (
                <>
                    <div className="flex items-center justify-between gap-3 flex-wrap">
                        <button onClick={tornaAlCatalogo} className="flex items-center gap-1.5 min-h-[40px] lg:min-h-0 font-body text-xs text-nebbia/40 hover:text-oro transition-colors">
                            <ChevronLeft size={13} /> {macroFonteSelezionata.richiedeSottoSelezione ? 'Tutti i tribunali' : 'Tutte le fonti'}
                        </button>
                        <p className="font-display text-xl text-nebbia">
                            {sottoFonteSelezionataObj
                                ? `${macroFonteSelezionata.label.split(' \u2014 ')[0]} \u2014 ${sottoFonteSelezionataObj.l}`
                                : macroFonteSelezionata.label}
                        </p>
                    </div>

                    <div className="bg-slate border border-white/5 p-4 space-y-3">
                        <div className="flex flex-col sm:flex-row gap-2">
                            <div className="relative flex-1">
                                <Search size={13} className="absolute left-3 top-1/2 -translate-y-1/2 text-nebbia/30" />
                                <input
                                    placeholder="Cerca in oggetto e principio di diritto..."
                                    value={ricerca}
                                    onChange={e => setRicerca(e.target.value)}
                                    onKeyDown={e => { if (e.key === 'Enter') avviaRicerca() }}
                                    className="w-full bg-petrolio border border-white/10 text-nebbia font-body text-sm pl-9 pr-4 py-2.5 outline-none focus:border-oro/50 placeholder:text-nebbia/25"
                                />
                            </div>
                            <button onClick={avviaRicerca} className="flex items-center justify-center gap-2 w-full sm:w-auto px-4 py-2.5 bg-oro/10 border border-oro/30 text-oro font-body text-sm hover:bg-oro/20 transition-colors">
                                <Search size={13} /> Cerca
                            </button>
                        </div>

                        <div className="flex flex-wrap items-center gap-3">
                            <div className="flex items-center gap-1.5 text-nebbia/30">
                                <Filter size={12} />
                                <span className="font-body text-xs uppercase tracking-widest">Filtri</span>
                            </div>

                            {macroFonteSelezionata.sotto.length > 1 && !macroFonteSelezionata.richiedeSottoSelezione && (
                                <select value={filtroSottoFonte} onChange={e => setFiltroSottoFonte(e.target.value)}
                                    className="w-full sm:w-auto bg-petrolio border border-white/10 text-nebbia/60 font-body text-xs px-3 py-2 sm:py-1.5 outline-none focus:border-oro/40 sm:max-w-xs">
                                    <option value="">Tutte le sezioni / sedi</option>
                                    {macroFonteSelezionata.sotto
                                        .map(s => ({ ...s, n: conteggiSottoFonte[s.v] ?? 0 }))
                                        .filter(s => s.n > 0)
                                        .sort((a, b) => a.l.localeCompare(b.l))
                                        .map(s => (
                                            <option key={s.v} value={s.v}>
                                                {s.l} ({s.n.toLocaleString('it-IT')})
                                            </option>
                                        ))}
                                </select>
                            )}

                            <select value={filtroAnno} onChange={e => setFiltroAnno(e.target.value)}
                                className="w-full sm:w-auto bg-petrolio border border-white/10 text-nebbia/60 font-body text-xs px-3 py-2 sm:py-1.5 outline-none focus:border-oro/40">
                                <option value="">Tutti gli anni</option>
                                {anniOpzioni.map(a => <option key={a} value={a}>{a}</option>)}
                            </select>

                            <select value={filtroTipo} onChange={e => setFiltroTipo(e.target.value)}
                                className="w-full sm:w-auto bg-petrolio border border-white/10 text-nebbia/60 font-body text-xs px-3 py-2 sm:py-1.5 outline-none focus:border-oro/40">
                                {TIPI_FILTRO.map(t => <option key={t.v} value={t.v}>{t.l}</option>)}
                            </select>

                            {(filtroSottoFonte || filtroAnno || filtroTipo || ricercaAttiva) && (
                                <button onClick={() => {
                                    setFiltroSottoFonte(''); setFiltroAnno(''); setFiltroTipo('')
                                    setRicerca(''); setRicercaAttiva('')
                                }}
                                    className="font-body text-xs text-nebbia/30 hover:text-red-400 transition-colors flex items-center gap-1 min-h-[40px] lg:min-h-0">
                                    <X size={11} /> Reset
                                </button>
                            )}
                        </div>
                    </div>

                    <BloccoRisultati
                        loadingRisultati={loadingRisultati}
                        risultati={risultati}
                        totale={totaleSentenze}
                        paginaSentenze={paginaSentenze}
                        setPaginaSentenze={setPaginaSentenze}
                        navigate={navigate}
                        titoloSentenza={titoloSentenza}
                        labelTipoProvvedimento={labelTipoProvvedimento}
                        perPagina={PER_PAGINA_SENTENZE}
                    />
                </>
            )}
        </div>
    )
}


// ─── Componente helper riutilizzato dalle due viste ─────────────
// (mettilo subito prima o dopo TabSentenze nel file)
function BloccoRisultati({
    loadingRisultati, risultati, totale, paginaSentenze, setPaginaSentenze,
    navigate, titoloSentenza, labelTipoProvvedimento, perPagina
}) {
    if (loadingRisultati) return (
        <div className="flex items-center justify-center py-16">
            <span className="animate-spin w-6 h-6 border-2 border-oro border-t-transparent rounded-full" />
        </div>
    )
    if (risultati.length === 0) return (
        <div className="bg-slate border border-white/5 p-12 text-center">
            <p className="font-body text-sm text-nebbia/40">Nessuna sentenza trovata con questi filtri</p>
        </div>
    )

    return (
        <>
            <div className="space-y-3">
                {risultati.map(s => {
                    const dataVisibile = s.data_pubblicazione ?? s.data_deposito
                    const titolo = titoloSentenza(s)
                    const prefix = window.location.pathname.startsWith('/area') ? '/area' : '/banca-dati'
                    const targetPath = `${prefix}/lexum/${s.id}`

                    return (
                        <button
                            key={`${s.sorgente}-${s.id}`}
                            onClick={() => navigate(targetPath)}
                            className="w-full text-left bg-slate border p-5 transition-all border-white/5 hover:border-salvia/20"
                        >
                            <div className="flex flex-col lg:flex-row items-start justify-between gap-3 lg:gap-4">
                                <div className="flex-1 min-w-0 w-full">
                                    <div className="flex items-center gap-2 mb-2 flex-wrap">
                                        <span className="font-body text-xs text-nebbia/60">{titolo}</span>
                                        {s.tipo_provvedimento && (
                                            <span className="font-body text-[10px] text-nebbia/50 border border-white/10 px-1.5 py-0.5 uppercase tracking-wider">
                                                {labelTipoProvvedimento(s.tipo_provvedimento)}
                                            </span>
                                        )}
                                        {dataVisibile && (
                                            <span className="font-body text-[10px] text-nebbia/30 flex items-center gap-1">
                                                <Calendar size={9} /> {new Date(dataVisibile).toLocaleDateString('it-IT')}
                                            </span>
                                        )}
                                    </div>
                                    <h3 className="font-body text-sm font-medium text-nebbia mb-1.5 leading-snug break-words">{s.oggetto ?? '\u2014'}</h3>
                                    {s.principio_diritto && (
                                        <p className="font-body text-xs text-nebbia/50 leading-relaxed line-clamp-2 break-words">{s.principio_diritto}</p>
                                    )}
                                </div>

                            </div>
                        </button>
                    )
                })}
            </div>

            {totale > perPagina && (
                <div className="flex items-center justify-between bg-slate border border-white/5 px-4 py-3">
                    <p className="font-body text-xs text-nebbia/30">
                        {paginaSentenze * perPagina + 1}-{Math.min((paginaSentenze + 1) * perPagina, totale)} di {totale.toLocaleString('it-IT')}
                    </p>
                    <div className="flex gap-2">
                        <button onClick={() => setPaginaSentenze(p => Math.max(0, p - 1))} disabled={paginaSentenze === 0}
                            className="px-3 py-1.5 min-h-[40px] lg:min-h-0 bg-petrolio border border-white/10 text-nebbia/50 font-body text-xs hover:text-nebbia transition-colors disabled:opacity-30">{'\u2190'} Prev</button>
                        <button onClick={() => setPaginaSentenze(p => p + 1)} disabled={(paginaSentenze + 1) * perPagina >= totale}
                            className="px-3 py-1.5 min-h-[40px] lg:min-h-0 bg-petrolio border border-white/10 text-nebbia/50 font-body text-xs hover:text-nebbia transition-colors disabled:opacity-30">Next {'\u2192'}</button>
                    </div>
                </div>
            )}
        </>
    )
}

// ═══════════════════════════════════════════════════════════
// TAB TRIBUTARIO — sentenze CGT (Banca Dati MEF)
// Catalogo: Primo grado / Secondo grado
// Licenza: CC BY-NC 3.0 IT (attribuzione obbligatoria)
// ═══════════════════════════════════════════════════════════
function TabTributario() {
    const navigate = useNavigate()

    const [vista, setVista] = useState('catalogo')
    const [gradoSelezionato, setGradoSelezionato] = useState(null)

    const [loadingCatalogo, setLoadingCatalogo] = useState(false)

    const [ricerca, setRicerca] = useState('')
    const [ricercaAttiva, setRicercaAttiva] = useState('')
    const [filtroAnno, setFiltroAnno] = useState('')
    const [filtroAutorita, setFiltroAutorita] = useState('')
    const [filtroEsito, setFiltroEsito] = useState('')

    const [risultati, setRisultati] = useState([])
    const [totaleSentenze, setTotaleSentenze] = useState(0)
    const [paginaSentenze, setPaginaSentenze] = useState(0)
    const [loadingRisultati, setLoadingRisultati] = useState(false)
    const [autoritaDisponibili, setAutoritaDisponibili] = useState([])

    // Conteggi dalla MV (rinfrescati ogni notte dal cron alle 03:00 UTC)
    const [conteggiPerGrado, setConteggiPerGrado] = useState({})
    const [conteggiBreakdown, setConteggiBreakdown] = useState([])

    const PER_PAGINA = 50

    // Carica conteggi dalla MV al primo render
    useEffect(() => {
        async function caricaConteggi() {
            const { data } = await supabase
                .from('conteggi_bdgt_mef')
                .select('grado_commissione, anno, autorita_emittente, totale')

            if (!data) return

            setConteggiBreakdown(data)

            const perGrado = {}
            for (const r of data) {
                if (!r.grado_commissione) continue
                perGrado[r.grado_commissione] = (perGrado[r.grado_commissione] ?? 0) + Number(r.totale)
            }
            setConteggiPerGrado(perGrado)
        }
        caricaConteggi()
    }, [])

    useEffect(() => {
        setPaginaSentenze(0)
    }, [gradoSelezionato, ricercaAttiva, filtroAnno, filtroAutorita, filtroEsito])

    useEffect(() => {
        if (vista !== 'grado' || !gradoSelezionato) return
        caricaSentenze()
    }, [vista, gradoSelezionato, ricercaAttiva, filtroAnno, filtroAutorita, filtroEsito, paginaSentenze])

    async function caricaSentenze() {
        setLoadingRisultati(true)

        const offsetStart = paginaSentenze * PER_PAGINA
        const offsetEnd = offsetStart + PER_PAGINA - 1

        try {
            // ── COUNT ──
            // Con filtri "leggeri" (grado + anno + autorita) il count si calcola
            // dalla MV. Con filtro esito o ricerca testuale fallback al count
            // diretto (subset gia' filtrato per grado, scansiona poco).
            const usaMV = !filtroEsito && !ricercaAttiva.trim()

            if (usaMV) {
                const totaleDaMV = conteggiBreakdown.reduce((acc, r) => {
                    if (r.grado_commissione !== gradoSelezionato) return acc
                    if (filtroAnno && r.anno !== parseInt(filtroAnno)) return acc
                    if (filtroAutorita && r.autorita_emittente !== filtroAutorita) return acc
                    return acc + Number(r.totale)
                }, 0)
                setTotaleSentenze(totaleDaMV)
            }

            // ── DATA ──
            const baseSelect = 'id, organo, autorita_emittente, grado_commissione, numero, anno, data_emissione, data_deposito, oggetto, principio_diritto, esito, tipo_provvedimento'

            let q = supabase
                .from('giurisprudenza_bdgt_mef')
                .select(baseSelect, usaMV ? undefined : { count: 'exact' })
                .eq('grado_commissione', gradoSelezionato)

            if (filtroAnno) q = q.eq('anno', parseInt(filtroAnno))
            if (filtroAutorita) q = q.eq('autorita_emittente', filtroAutorita)
            if (filtroEsito) q = q.eq('esito', filtroEsito)
            if (ricercaAttiva.trim()) {
                q = q.or(`oggetto.ilike.%${ricercaAttiva}%,principio_diritto.ilike.%${ricercaAttiva}%`)
            }

            q = q.order('data_deposito', { ascending: false, nullsFirst: false })
                .range(offsetStart, offsetEnd)

            const { data, count } = await q
            setRisultati(data ?? [])
            if (!usaMV) setTotaleSentenze(count ?? 0)

            const autSet = new Set()
            for (const r of data ?? []) {
                if (r.autorita_emittente) autSet.add(r.autorita_emittente)
            }
            setAutoritaDisponibili([...autSet].sort())
        } finally {
            setLoadingRisultati(false)
        }
    }

    function apriGrado(grado) {
        setGradoSelezionato(grado)
        setVista('grado')
        setRicerca(''); setRicercaAttiva('')
        setFiltroAnno(''); setFiltroAutorita(''); setFiltroEsito('')
    }

    function tornaAlCatalogo() {
        setVista('catalogo')
        setGradoSelezionato(null)
        setRisultati([])
    }

    function avviaRicerca() { setRicercaAttiva(ricerca) }

    function titoloSentenza(s) {
        const parti = [s.organo, s.numero && `n. ${s.numero}`, s.anno].filter(Boolean)
        return parti.join(' · ') || 'Sentenza CGT'
    }

    function labelTipoProvvedimento(t) {
        const map = {
            sentenza: 'Sentenza',
            ordinanza: 'Ordinanza',
            ordinanza_interlocutoria: 'Ord. interlocutoria',
            decreto_presidenziale: 'Decreto',
        }
        return map[t] ?? t
    }

    const ESITI_FILTRO = [
        { v: '', l: 'Tutti gli esiti' },
        { v: 'favorevole al contribuente', l: 'Favorevole al contribuente' },
        { v: "favorevole all'ufficio", l: "Favorevole all'ufficio" },
        { v: 'parzialmente accolto', l: 'Parzialmente accolto' },
        { v: 'cessata materia del contendere', l: 'Cessata materia' },
        { v: 'estinto', l: 'Estinto' },
        { v: 'inammissibile', l: 'Inammissibile' },
        { v: 'rinvio', l: 'Rinvio' },
        { v: 'spese compensate', l: 'Spese compensate' },
    ]

    const annoCorrente = new Date().getFullYear()
    const anniOpzioni = Array.from({ length: 10 }, (_, i) => annoCorrente - i)

    return (
        <div className="space-y-5">

            <div className="bg-petrolio/60 border border-salvia/15 px-4 py-3 flex items-start gap-3">
                <Scale size={14} className="text-salvia shrink-0 mt-0.5" />
                <div className="flex-1">
                    <p className="font-body text-xs text-nebbia/70 leading-relaxed">
                        Sentenze delle <strong className="text-nebbia">Corti di Giustizia Tributaria</strong> (CGT 1° e 2° grado).
                    </p>
                    <p className="font-body text-xs text-nebbia/40 mt-1 leading-relaxed">
                        Fonte: MEF — Banca Dati Giurisprudenza Tributaria · Licenza CC BY-NC 3.0 IT
                    </p>
                </div>
            </div>

            {vista === 'catalogo' && (
                <>
                    {loadingCatalogo ? (
                        <div className="flex items-center justify-center py-20">
                            <span className="animate-spin w-6 h-6 border-2 border-oro border-t-transparent rounded-full" />
                        </div>
                    ) : (
                        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                            <button onClick={() => apriGrado('primo_grado')}
                                className="bg-slate border border-white/5 p-6 text-left hover:border-oro/30 hover:bg-petrolio/60 transition-all group">
                                <div className="flex items-start justify-between gap-3 mb-3">
                                    <div className="flex items-center gap-2">
                                        <Scale size={16} className="text-oro/60 shrink-0" />
                                        <p className="font-display text-lg text-nebbia group-hover:text-oro transition-colors">
                                            Primo grado
                                        </p>
                                    </div>
                                    <ChevronRight size={14} className="text-nebbia/20 group-hover:text-oro/60 transition-colors shrink-0 mt-1.5" />
                                </div>
                                <p className="font-body text-xs text-nebbia/40 leading-relaxed mb-2">
                                    Commissioni Tributarie Provinciali e CGT di Primo Grado
                                </p>
                            </button>

                            <button onClick={() => apriGrado('secondo_grado')}
                                className="bg-slate border border-white/5 p-6 text-left hover:border-oro/30 hover:bg-petrolio/60 transition-all group">
                                <div className="flex items-start justify-between gap-3 mb-3">
                                    <div className="flex items-center gap-2">
                                        <Scale size={16} className="text-oro/60 shrink-0" />
                                        <p className="font-display text-lg text-nebbia group-hover:text-oro transition-colors">
                                            Secondo grado
                                        </p>
                                    </div>
                                    <ChevronRight size={14} className="text-nebbia/20 group-hover:text-oro/60 transition-colors shrink-0 mt-1.5" />
                                </div>
                                <p className="font-body text-xs text-nebbia/40 leading-relaxed mb-2">
                                    Commissioni Tributarie Regionali e CGT di Secondo Grado (appello)
                                </p>
                            </button>
                        </div>
                    )}
                </>
            )}

            {vista === 'grado' && (
                <>
                    <div className="flex items-center justify-between gap-3 flex-wrap">
                        <button onClick={tornaAlCatalogo} className="flex items-center gap-1.5 min-h-[40px] lg:min-h-0 font-body text-xs text-nebbia/40 hover:text-oro transition-colors">
                            <ChevronLeft size={13} /> Primo / Secondo grado
                        </button>
                        <p className="font-display text-xl text-nebbia">
                            {gradoSelezionato === 'primo_grado' ? 'Primo grado' : 'Secondo grado'}
                        </p>
                    </div>

                    <div className="bg-slate border border-white/5 p-4 space-y-3">
                        <div className="flex flex-col sm:flex-row gap-2">
                            <div className="relative flex-1">
                                <Search size={13} className="absolute left-3 top-1/2 -translate-y-1/2 text-nebbia/30" />
                                <input
                                    placeholder="Cerca in oggetto e principio di diritto..."
                                    value={ricerca}
                                    onChange={e => setRicerca(e.target.value)}
                                    onKeyDown={e => { if (e.key === 'Enter') avviaRicerca() }}
                                    className="w-full bg-petrolio border border-white/10 text-nebbia font-body text-sm pl-9 pr-4 py-2.5 outline-none focus:border-oro/50 placeholder:text-nebbia/25"
                                />
                            </div>
                            <button onClick={avviaRicerca} className="flex items-center justify-center gap-2 w-full sm:w-auto px-4 py-2.5 bg-oro/10 border border-oro/30 text-oro font-body text-sm hover:bg-oro/20 transition-colors">
                                <Search size={13} /> Cerca
                            </button>
                        </div>

                        <div className="flex flex-wrap items-center gap-3">
                            <div className="flex items-center gap-1.5 text-nebbia/30">
                                <Filter size={12} />
                                <span className="font-body text-xs uppercase tracking-widest">Filtri</span>
                            </div>

                            <select value={filtroAnno} onChange={e => setFiltroAnno(e.target.value)}
                                className="w-full sm:w-auto bg-petrolio border border-white/10 text-nebbia/60 font-body text-xs px-3 py-2 sm:py-1.5 outline-none focus:border-oro/40">
                                <option value="">Tutti gli anni</option>
                                {anniOpzioni.map(a => <option key={a} value={a}>{a}</option>)}
                            </select>

                            {autoritaDisponibili.length > 0 && (
                                <select value={filtroAutorita} onChange={e => setFiltroAutorita(e.target.value)}
                                    className="w-full sm:w-auto bg-petrolio border border-white/10 text-nebbia/60 font-body text-xs px-3 py-2 sm:py-1.5 outline-none focus:border-oro/40">
                                    <option value="">Tutte le sedi</option>
                                    {autoritaDisponibili.map(a => <option key={a} value={a}>{a}</option>)}
                                </select>
                            )}

                            <select value={filtroEsito} onChange={e => setFiltroEsito(e.target.value)}
                                className="w-full sm:w-auto bg-petrolio border border-white/10 text-nebbia/60 font-body text-xs px-3 py-2 sm:py-1.5 outline-none focus:border-oro/40 sm:max-w-xs">
                                {ESITI_FILTRO.map(e => <option key={e.v} value={e.v}>{e.l}</option>)}
                            </select>

                            {(filtroAnno || filtroAutorita || filtroEsito || ricercaAttiva) && (
                                <button onClick={() => {
                                    setFiltroAnno(''); setFiltroAutorita(''); setFiltroEsito('')
                                    setRicerca(''); setRicercaAttiva('')
                                }}
                                    className="font-body text-xs text-nebbia/30 hover:text-red-400 transition-colors flex items-center gap-1 min-h-[40px] lg:min-h-0">
                                    <X size={11} /> Reset
                                </button>
                            )}
                        </div>
                    </div>

                    {loadingRisultati ? (
                        <div className="flex items-center justify-center py-16">
                            <span className="animate-spin w-6 h-6 border-2 border-oro border-t-transparent rounded-full" />
                        </div>
                    ) : risultati.length === 0 ? (
                        <div className="bg-slate border border-white/5 p-12 text-center">
                            <p className="font-body text-sm text-nebbia/40">Nessuna sentenza trovata con questi filtri</p>
                        </div>
                    ) : (
                        <>
                            <div className="space-y-3">
                                {risultati.map(s => {
                                    const dataVisibile = s.data_deposito ?? s.data_emissione
                                    const titolo = titoloSentenza(s)
                                    const prefix = window.location.pathname.startsWith('/area') ? '/area' : '/banca-dati'
                                    const targetPath = `${prefix}/tributario/${s.id}`

                                    return (
                                        <button
                                            key={s.id}
                                            onClick={() => navigate(targetPath)}
                                            className="w-full text-left bg-slate border border-white/5 hover:border-salvia/20 p-5 transition-all"
                                        >
                                            <div className="flex flex-col lg:flex-row items-start justify-between gap-3 lg:gap-4">
                                                <div className="flex-1 min-w-0 w-full">
                                                    <div className="flex items-center gap-2 mb-2 flex-wrap">
                                                        <span className="font-body text-xs text-nebbia/60">{titolo}</span>
                                                        {s.tipo_provvedimento && (
                                                            <span className="font-body text-[10px] text-nebbia/50 border border-white/10 px-1.5 py-0.5 uppercase tracking-wider">
                                                                {labelTipoProvvedimento(s.tipo_provvedimento)}
                                                            </span>
                                                        )}
                                                        {dataVisibile && (
                                                            <span className="font-body text-[10px] text-nebbia/30 flex items-center gap-1">
                                                                <Calendar size={9} /> {new Date(dataVisibile).toLocaleDateString('it-IT')}
                                                            </span>
                                                        )}
                                                        {s.esito && (
                                                            <span className="font-body text-[10px] text-salvia border border-salvia/30 px-1.5 py-0.5 bg-salvia/5">
                                                                {s.esito}
                                                            </span>
                                                        )}
                                                    </div>
                                                    <h3 className="font-body text-sm font-medium text-nebbia mb-1.5 leading-snug break-words">{s.oggetto ?? '—'}</h3>
                                                    {s.principio_diritto && (
                                                        <p className="font-body text-xs text-nebbia/50 leading-relaxed line-clamp-2 break-words">{s.principio_diritto}</p>
                                                    )}
                                                </div>
                                                <div className="shrink-0">
                                                    <span className="font-body text-xs text-salvia border border-salvia/30 px-2 py-1 bg-salvia/5">
                                                        Gratuita
                                                    </span>
                                                </div>
                                            </div>
                                        </button>
                                    )
                                })}
                            </div>

                            {totaleSentenze > PER_PAGINA && (
                                <div className="flex items-center justify-between bg-slate border border-white/5 px-4 py-3">
                                    <p className="font-body text-xs text-nebbia/30">
                                        {paginaSentenze * PER_PAGINA + 1}-{Math.min((paginaSentenze + 1) * PER_PAGINA, totaleSentenze)} di {totaleSentenze.toLocaleString('it-IT')}
                                    </p>
                                    <div className="flex gap-2">
                                        <button onClick={() => setPaginaSentenze(p => Math.max(0, p - 1))} disabled={paginaSentenze === 0}
                                            className="px-3 py-1.5 min-h-[40px] lg:min-h-0 bg-petrolio border border-white/10 text-nebbia/50 font-body text-xs hover:text-nebbia transition-colors disabled:opacity-30">← Prev</button>
                                        <button onClick={() => setPaginaSentenze(p => p + 1)} disabled={(paginaSentenze + 1) * PER_PAGINA >= totaleSentenze}
                                            className="px-3 py-1.5 min-h-[40px] lg:min-h-0 bg-petrolio border border-white/10 text-nebbia/50 font-body text-xs hover:text-nebbia transition-colors disabled:opacity-30">Next →</button>
                                    </div>
                                </div>
                            )}
                        </>
                    )}
                </>
            )}
        </div>
    )
}

// ═══════════════════════════════════════════════════════════════
// TAB PRASSI — invariato (non aveva bottoni di salvataggio)
// ═══════════════════════════════════════════════════════════════
function TabPrassi() {
    const navigate = useNavigate()

    const [enti, setEnti] = useState([])
    const [conteggiPerEnte, setConteggiPerEnte] = useState({})
    const [loading, setLoading] = useState(true)

    const [vista, setVista] = useState('catalogo')
    const [enteSelezionato, setEnteSelezionato] = useState(null)

    const [ricerca, setRicerca] = useState('')
    const [ricercaAttiva, setRicercaAttiva] = useState('')
    const [filtroAnno, setFiltroAnno] = useState('')
    const [filtroCategoria, setFiltroCategoria] = useState('')

    const [risultati, setRisultati] = useState([])
    const [totalePrassi, setTotalePrassi] = useState(0)
    const [paginaPrassi, setPaginaPrassi] = useState(0)
    const [loadingRisultati, setLoadingRisultati] = useState(false)

    const PER_PAGINA_PRASSI = 50

    const [mappaCategorie, setMappaCategorie] = useState({})

    useEffect(() => {
        async function caricaDatiBase() {
            setLoading(true)

            const { data: entiData } = await supabase
                .from('enti')
                .select('codice, label, descrizione, macro_area, ordine')
                .order('ordine')
            setEnti(entiData ?? [])

            const { data: prassiCounts } = await supabase
                .from('conteggi_fonti_prassi')
                .select('fonte, totale')
            const conteggi = {}
            for (const r of prassiCounts ?? []) {
                conteggi[r.fonte] = Number(r.totale)
            }
            setConteggiPerEnte(conteggi)

            const { data: cat } = await supabase
                .from('codici_lex')
                .select('codice, label')
            const m = {}
            for (const c of cat ?? []) m[c.codice] = c.label
            setMappaCategorie(m)

            setLoading(false)
        }
        caricaDatiBase()
    }, [])

    useEffect(() => {
        // Reset pagina quando cambiano filtri/ente
        setPaginaPrassi(0)
    }, [enteSelezionato?.codice, ricercaAttiva, filtroAnno, filtroCategoria])

    useEffect(() => {
        if (vista !== 'ente' || !enteSelezionato) return
        caricaPrassi()
    }, [vista, enteSelezionato, ricercaAttiva, filtroAnno, filtroCategoria, paginaPrassi])

    async function caricaPrassi() {
        setLoadingRisultati(true)

        const offsetStart = paginaPrassi * PER_PAGINA_PRASSI
        const offsetEnd = offsetStart + PER_PAGINA_PRASSI - 1

        let q = supabase
            .from('prassi')
            .select('id, fonte, numero, anno, data_pubblicazione, data_emanazione, oggetto, sintesi, categorie_lex', { count: 'exact' })
            .eq('fonte', enteSelezionato.codice)
            .eq('vigente', true)

        if (filtroAnno) q = q.eq('anno', parseInt(filtroAnno))
        if (filtroCategoria) q = q.contains('categorie_lex', [filtroCategoria])
        if (ricercaAttiva.trim()) {
            q = q.or(`oggetto.ilike.%${ricercaAttiva}%,sintesi.ilike.%${ricercaAttiva}%`)
        }

        const { data, count } = await q
            .order('data_pubblicazione', { ascending: false, nullsFirst: false })
            .range(offsetStart, offsetEnd)

        setRisultati(data ?? [])
        setTotalePrassi(count ?? 0)
        setLoadingRisultati(false)
    }

    function apriEnte(ente) {
        setEnteSelezionato(ente)
        setVista('ente')
        setRicerca(''); setRicercaAttiva('')
        setFiltroAnno(''); setFiltroCategoria('')
    }

    function tornaAlCatalogo() {
        setVista('catalogo')
        setEnteSelezionato(null)
        setRisultati([])
    }

    function avviaRicerca() { setRicercaAttiva(ricerca) }

    if (vista === 'catalogo') {
        if (loading) return (
            <div className="flex items-center justify-center py-20">
                <span className="animate-spin w-6 h-6 border-2 border-oro border-t-transparent rounded-full" />
            </div>
        )

        const entiVisibili = enti.filter(e => (conteggiPerEnte[e.codice] ?? 0) > 0)

        if (entiVisibili.length === 0) {
            return (
                <div className="bg-slate border border-white/5 p-12 text-center">
                    <Building2 size={32} className="text-nebbia/15 mx-auto mb-3" />
                    <p className="font-body text-sm text-nebbia/40">Nessuna prassi disponibile</p>
                </div>
            )
        }

        return (
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
                {entiVisibili.map(e => (
                    <button key={e.codice} onClick={() => apriEnte(e)}
                        className="bg-slate border border-white/5 px-4 py-3.5 text-left hover:border-oro/30 hover:bg-petrolio/60 transition-all group">
                        <div className="flex items-center justify-between gap-3">
                            <p className="font-body text-sm font-medium text-nebbia group-hover:text-oro transition-colors truncate">
                                {e.label}
                            </p>
                            <ChevronRight size={14} className="text-nebbia/20 group-hover:text-oro/60 transition-colors shrink-0" />
                        </div>
                    </button>
                ))}
            </div>
        )
    }

    const annoCorrente = new Date().getFullYear()
    const anniOpzioni = Array.from({ length: 25 }, (_, i) => annoCorrente - i)

    const categorieUsate = new Set()
    for (const r of risultati) {
        for (const c of r.categorie_lex ?? []) categorieUsate.add(c)
    }
    const categorieArr = [...categorieUsate].sort()

    return (
        <div className="space-y-5">
            <div className="flex items-center justify-between gap-3 flex-wrap">
                <button onClick={tornaAlCatalogo} className="flex items-center gap-1.5 min-h-[40px] lg:min-h-0 font-body text-xs text-nebbia/40 hover:text-oro transition-colors">
                    <ChevronLeft size={13} /> Tutti gli enti
                </button>
                <p className="font-body text-lg font-medium text-nebbia">{enteSelezionato.label}</p>
            </div>

            <div className="bg-slate border border-white/5 p-4 space-y-3">
                <div className="flex flex-col sm:flex-row gap-2">
                    <div className="relative flex-1">
                        <Search size={13} className="absolute left-3 top-1/2 -translate-y-1/2 text-nebbia/30" />
                        <input
                            placeholder="Cerca in oggetto e sintesi..."
                            value={ricerca}
                            onChange={e => setRicerca(e.target.value)}
                            onKeyDown={e => { if (e.key === 'Enter') avviaRicerca() }}
                            className="w-full bg-petrolio border border-white/10 text-nebbia font-body text-sm pl-9 pr-4 py-2.5 outline-none focus:border-oro/50 placeholder:text-nebbia/25"
                        />
                    </div>
                    <button onClick={avviaRicerca} className="flex items-center justify-center gap-2 w-full sm:w-auto px-4 py-2.5 bg-oro/10 border border-oro/30 text-oro font-body text-sm hover:bg-oro/20 transition-colors">
                        <Search size={13} /> Cerca
                    </button>
                </div>

                <div className="flex flex-wrap items-center gap-3">
                    <div className="flex items-center gap-1.5 text-nebbia/30">
                        <Filter size={12} />
                        <span className="font-body text-xs uppercase tracking-widest">Filtri</span>
                    </div>

                    <select value={filtroAnno} onChange={e => setFiltroAnno(e.target.value)}
                        className="w-full sm:w-auto bg-petrolio border border-white/10 text-nebbia/60 font-body text-xs px-3 py-2 sm:py-1.5 outline-none focus:border-oro/40">
                        <option value="">Tutti gli anni</option>
                        {anniOpzioni.map(a => <option key={a} value={a}>{a}</option>)}
                    </select>

                    {categorieArr.length > 0 && (
                        <select value={filtroCategoria} onChange={e => setFiltroCategoria(e.target.value)}
                            className="w-full sm:w-auto bg-petrolio border border-white/10 text-nebbia/60 font-body text-xs px-3 py-2 sm:py-1.5 outline-none focus:border-oro/40">
                            <option value="">Tutte le categorie</option>
                            {categorieArr.map(c => (
                                <option key={c} value={c}>{mappaCategorie[c] ?? c}</option>
                            ))}
                        </select>
                    )}

                    {(filtroAnno || filtroCategoria || ricercaAttiva) && (
                        <button onClick={() => {
                            setFiltroAnno(''); setFiltroCategoria('')
                            setRicerca(''); setRicercaAttiva('')
                        }}
                            className="font-body text-xs text-nebbia/30 hover:text-red-400 transition-colors flex items-center gap-1 min-h-[40px] lg:min-h-0">
                            <X size={11} /> Reset
                        </button>
                    )}
                </div>
            </div>

            {loadingRisultati ? (
                <div className="flex items-center justify-center py-16">
                    <span className="animate-spin w-6 h-6 border-2 border-oro border-t-transparent rounded-full" />
                </div>
            ) : risultati.length === 0 ? (
                <div className="bg-slate border border-white/5 p-12 text-center">
                    <p className="font-body text-sm text-nebbia/40">Nessuna prassi trovata con questi filtri</p>
                </div>
            ) : (
                <>
                    <div className="space-y-3">
                        {risultati.map(p => {
                            const dataVisibile = p.data_pubblicazione ?? p.data_emanazione
                            const riferimento = [p.numero && `n. ${p.numero}`, p.anno].filter(Boolean).join(' · ')
                            return (
                                <button
                                    key={p.id}
                                    onClick={() => navigate(`${window.location.pathname.startsWith('/area') ? '/area' : '/banca-dati'}/prassi/${p.id}`)}
                                    className="w-full text-left bg-slate border border-white/5 hover:border-salvia/20 p-5 transition-all"
                                >
                                    <div className="flex flex-col lg:flex-row items-start justify-between gap-3 lg:gap-4">
                                        <div className="flex-1 min-w-0 w-full">
                                            <div className="flex items-center gap-2 mb-2 flex-wrap">
                                                {riferimento && (
                                                    <span className="font-body text-xs text-nebbia/60">{riferimento}</span>
                                                )}
                                                {dataVisibile && (
                                                    <span className="font-body text-[10px] text-nebbia/30 flex items-center gap-1">
                                                        <Calendar size={9} /> {new Date(dataVisibile).toLocaleDateString('it-IT')}
                                                    </span>
                                                )}
                                            </div>
                                            <h3 className="font-body text-sm font-medium text-nebbia mb-1.5 leading-snug break-words">{p.oggetto ?? '—'}</h3>
                                            {p.sintesi && (
                                                <p className="font-body text-xs text-nebbia/50 leading-relaxed line-clamp-2">{p.sintesi}</p>
                                            )}
                                            {(p.categorie_lex ?? []).length > 0 && (
                                                <div className="flex flex-wrap gap-1 mt-2">
                                                    {p.categorie_lex.slice(0, 4).map(c => (
                                                        <span key={c} className="font-body text-[10px] text-nebbia/50 border border-white/10 px-1.5 py-0.5">
                                                            {mappaCategorie[c] ?? c}
                                                        </span>
                                                    ))}
                                                    {p.categorie_lex.length > 4 && (
                                                        <span className="font-body text-[10px] text-nebbia/30">+{p.categorie_lex.length - 4}</span>
                                                    )}
                                                </div>
                                            )}
                                        </div>
                                        <div className="shrink-0 flex flex-row lg:flex-col items-start lg:items-end gap-2">
                                            <span className="font-body text-xs text-salvia border border-salvia/30 px-2 py-1 bg-salvia/5">
                                                Gratuita
                                            </span>
                                        </div>
                                    </div>
                                </button>
                            )
                        })}
                    </div>

                    {totalePrassi > PER_PAGINA_PRASSI && (
                        <div className="flex items-center justify-between bg-slate border border-white/5 px-4 py-3">
                            <p className="font-body text-xs text-nebbia/30">
                                {paginaPrassi * PER_PAGINA_PRASSI + 1}–{Math.min((paginaPrassi + 1) * PER_PAGINA_PRASSI, totalePrassi)} di {totalePrassi.toLocaleString('it-IT')}
                            </p>
                            <div className="flex gap-2">
                                <button onClick={() => setPaginaPrassi(p => Math.max(0, p - 1))} disabled={paginaPrassi === 0}
                                    className="px-3 py-1.5 min-h-[40px] lg:min-h-0 bg-petrolio border border-white/10 text-nebbia/50 font-body text-xs hover:text-nebbia transition-colors disabled:opacity-30">← Prev</button>
                                <button onClick={() => setPaginaPrassi(p => p + 1)} disabled={(paginaPrassi + 1) * PER_PAGINA_PRASSI >= totalePrassi}
                                    className="px-3 py-1.5 min-h-[40px] lg:min-h-0 bg-petrolio border border-white/10 text-nebbia/50 font-body text-xs hover:text-nebbia transition-colors disabled:opacity-30">Next →</button>
                            </div>
                        </div>
                    )}
                </>
            )}
        </div>
    )
}

// ═══════════════════════════════════════════════════════════════
// WRAPPER tab "Italiana" con 2 sotto-tab: Codici / Leggi e decreti
// ═══════════════════════════════════════════════════════════════
function TabItalianaConSottoTab({ crediti, setCrediti, messaggiConversazione, setMessaggiConversazione }) {
    const [sottoTab, setSottoTab] = useState('codici')

    return (
        <div className="space-y-5">
            <div className="flex gap-1 bg-slate border border-white/5 p-1 w-full lg:w-fit overflow-x-auto">
                <button onClick={() => setSottoTab('codici')}
                    className={`shrink-0 whitespace-nowrap min-h-[44px] lg:min-h-0 flex items-center gap-2 px-3 py-1.5 font-body text-xs transition-colors ${sottoTab === 'codici' ? 'bg-salvia/10 text-salvia border border-salvia/30' : 'text-nebbia/40 hover:text-nebbia'}`}>
                    <BookOpen size={12} /> Principali Codici
                </button>
                <button onClick={() => setSottoTab('leggi_decreti')}
                    className={`shrink-0 whitespace-nowrap min-h-[44px] lg:min-h-0 flex items-center gap-2 px-3 py-1.5 font-body text-xs transition-colors ${sottoTab === 'leggi_decreti' ? 'bg-salvia/10 text-salvia border border-salvia/30' : 'text-nebbia/40 hover:text-nebbia'}`}>
                    <FileText size={12} /> Leggi e decreti
                </button>
            </div>

            {sottoTab === 'codici' && (
                <TabNormativa
                    datasetFonte="it"
                    key="it"
                    crediti={crediti}
                    setCrediti={setCrediti}
                    messaggiConversazione={messaggiConversazione}
                    setMessaggiConversazione={setMessaggiConversazione}
                />
            )}

            {sottoTab === 'leggi_decreti' && (
                <TabLeggiDecreti />
            )}
        </div>
    )
}

// ═══════════════════════════════════════════════════════════════
// NUOVA CHAT — Lex (29-10-2026, come nell'app): la conversazione con Lex ha la sua pagina,
// la Banca Dati qui sotto resta la ricerca manuale. Privati: /area/chat; professionisti: /chat.
// ═══════════════════════════════════════════════════════════════
export function NuovaChat() {
    const { crediti, setCrediti } = useCreditiAI()
    const [messaggiConversazione, setMessaggiConversazione] = useState([])

    return (
        <div className="space-y-5 pb-24">
            <PageHeader
                label="Nuova chat"
                title="Chiedi a Lex AI"
                subtitle="Lex cerca nelle norme, nella giurisprudenza e nella prassi e ti risponde citando le fonti"
            />

            <RicercaAI
                codice={null}
                crediti={crediti}
                setCrediti={setCrediti}
                messaggi={messaggiConversazione}
                onAggiornaMessaggi={setMessaggiConversazione}
            />
        </div>
    )
}

// ═══════════════════════════════════════════════════════════════
// COMPONENTE PRINCIPALE — "Banca dati": la ricerca manuale (Lex sta in NuovaChat)
// ═══════════════════════════════════════════════════════════════
export function BancaDati() {
    const { crediti, setCrediti } = useCreditiAI()
    const [messaggiConversazione, setMessaggiConversazione] = useState([])

    const [tabAttivo, setTabAttivo] = useState('italiana')

    return (
        <div className="space-y-5 pb-24">

            {/* Header */}
            <PageHeader
                label="Banca Dati"
                title="Codici, leggi, sentenze e prassi"
                subtitle="Sfoglia e cerca normativa italiana ed europea, giurisprudenza e prassi amministrativa"
            />

            {/* Tab primario Italiana | UE | Sentenze | Prassi */}
            <div className="space-y-5">
                <div className="flex items-center gap-3 flex-wrap">
                    <p className="section-label !m-0">Sfoglia</p>
                    <div className="flex gap-1 bg-slate border border-white/5 p-1 w-full lg:w-auto overflow-x-auto">
                        <button onClick={() => setTabAttivo('italiana')}
                            className={`shrink-0 whitespace-nowrap min-h-[44px] lg:min-h-0 flex items-center gap-2 px-3 py-1.5 font-body text-xs transition-colors ${tabAttivo === 'italiana' ? 'bg-oro/10 text-oro border border-oro/30' : 'text-nebbia/40 hover:text-nebbia'}`}>
                            <Flag size={12} /> Italiana
                        </button>
                        <button onClick={() => setTabAttivo('ue')}
                            className={`shrink-0 whitespace-nowrap min-h-[44px] lg:min-h-0 flex items-center gap-2 px-3 py-1.5 font-body text-xs transition-colors ${tabAttivo === 'ue' ? 'bg-oro/10 text-oro border border-oro/30' : 'text-nebbia/40 hover:text-nebbia'}`}>
                            <Globe size={12} /> UE
                        </button>
                        <button onClick={() => setTabAttivo('giurisprudenza')}
                            className={`shrink-0 whitespace-nowrap min-h-[44px] lg:min-h-0 flex items-center gap-2 px-3 py-1.5 font-body text-xs transition-colors ${tabAttivo === 'giurisprudenza' ? 'bg-oro/10 text-oro border border-oro/30' : 'text-nebbia/40 hover:text-nebbia'}`}>
                            <Landmark size={12} /> Giurisprudenza
                        </button>
                        <button onClick={() => setTabAttivo('tributario')}
                            className={`shrink-0 whitespace-nowrap min-h-[44px] lg:min-h-0 flex items-center gap-2 px-3 py-1.5 font-body text-xs transition-colors ${tabAttivo === 'tributario' ? 'bg-oro/10 text-oro border border-oro/30' : 'text-nebbia/40 hover:text-nebbia'}`}>
                            <Scale size={12} /> Tributario
                        </button>
                        <button onClick={() => setTabAttivo('prassi')}
                            className={`shrink-0 whitespace-nowrap min-h-[44px] lg:min-h-0 flex items-center gap-2 px-3 py-1.5 font-body text-xs transition-colors ${tabAttivo === 'prassi' ? 'bg-oro/10 text-oro border border-oro/30' : 'text-nebbia/40 hover:text-nebbia'}`}>
                            <ScrollText size={12} /> Prassi
                        </button>
                    </div>
                </div>

                {tabAttivo === 'italiana' && (
                    <TabItalianaConSottoTab
                        crediti={crediti}
                        setCrediti={setCrediti}
                        messaggiConversazione={messaggiConversazione}
                        setMessaggiConversazione={setMessaggiConversazione}
                    />
                )}
                {tabAttivo === 'ue' && (
                    <TabUE
                        key="ue"
                        crediti={crediti}
                        setCrediti={setCrediti}
                        messaggiConversazione={messaggiConversazione}
                        setMessaggiConversazione={setMessaggiConversazione}
                    />
                )}
                {tabAttivo === 'giurisprudenza' && <TabSentenze />}
                {tabAttivo === 'tributario' && <TabTributario />}
                {tabAttivo === 'prassi' && <TabPrassi />}
            </div>
        </div>
    )
}