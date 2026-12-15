// src/lib/soluzioni.js
//
// 15-12-2026: le pagine per chi cerca di comprare («gestionale studio legale», «software per commercialisti»…),
// le stesse di lexum.ch. Una pagina per ricerca: risposta diretta, cosa comprende, domande frequenti e prova
// gratuita. Per sua scelta niente prezzi e niente confronti con altri prodotti. Le legge anche il build
// (scripts/generate-seo-pages.mjs) per testata, testo, dati strutturati e sitemap: se ne aggiungi una, basta qui.

export const COMUNE = {
    prova: 'Prova gratis per 3 giorni',
    provaNota: 'Niente carta di credito. La banca dati resta gratuita anche dopo la prova.',
    domande: 'Domande frequenti',
    daLeggere: 'Per approfondire',
    ctaTitolo: 'Provalo sul lavoro',
    ctaEvidenza: 'di ogni giorno',
    ctaTesto: 'Tre giorni con banca dati, Lex, pratiche e fatture. Poi decidi tu.',
}

export const SOLUZIONI = [
    {
        slug: 'gestionale-studio-legale',
        metaTitolo: 'Gestionale per studio legale: prova gratuita di 3 giorni — Lexum',
        metaDescrizione: 'Gestionale per avvocati con banca dati, Lex AI, pratiche, scadenze, portale clienti e fatture con CPA e ritenuta d\'acconto. Prova gratuita di 3 giorni, senza carta di credito.',
        etichetta: 'Software per avvocati',
        titolo: 'Gestionale per',
        evidenza: 'studio legale',
        risposta: 'Lexum mette in un solo posto la banca dati giuridica, l\'assistente Lex, le pratiche, i clienti, le scadenze e le fatture dello studio. Si usa dal browser e si prova gratis per 3 giorni.',
        puntiTitolo: 'Cosa comprende',
        punti: [
            { titolo: 'Banca dati giuridica', testo: 'Oltre 4,5 milioni di documenti giuridici e fiscali: giurisprudenza e normativa italiana, diritto UE e prassi. Gratuita per chi si registra.' },
            { titolo: 'Lex, l\'assistente giuridico', testo: 'Risponde su norme e sentenze italiane citando le fonti, legge i documenti della pratica e prepara bozze di atti da rivedere.' },
            { titolo: 'Pratiche, clienti e scadenze', testo: 'Ogni pratica raccoglie documenti, ricerche, note interne e scadenze. Il calendario dello studio tiene udienze, appuntamenti e termini.' },
            { titolo: 'Fatture dello studio', testo: 'Fatture collegate a cliente e pratica, con IVA, CPA e ritenuta d\'acconto calcolate, numerazione per anno, PDF per il cliente e XML FatturaPA.' },
            { titolo: 'Portale clienti', testo: 'Il cliente vede le sue pratiche, i documenti, le scadenze e le fatture, e scrive allo studio da lì invece che per email.' },
            { titolo: 'Accessi per il team', testo: 'Ogni collaboratore ha il suo accesso: tu scegli chi vede l\'archivio completo e chi solo le pratiche assegnate.' },
        ],
        domande: [
            { d: 'Come funziona la prova gratuita?', r: 'Dura 3 giorni con 7 crediti per Lex. Si attiva da «Completa il profilo» con documento d\'identità, iscrizione all\'Albo e dati di fatturazione. Niente carta di credito.' },
            { d: 'Va bene anche per un avvocato che lavora da solo?', r: 'Sì: pratiche, clienti, scadenze e fatture stanno in un solo posto e si usa dal browser, senza installare nulla. Quando lo studio cresce si aggiungono altri accessi.' },
            { d: 'Le risposte di Lex si possono verificare?', r: 'Sì: Lex cita le norme e le sentenze su cui si basa, con il collegamento al testo nella banca dati.' },
            { d: 'Le fatture vanno allo SDI?', r: 'Lexum prepara il file XML FatturaPA: lo carichi tu sul Sistema di Interscambio o lo passi al tuo commercialista.' },
        ],
        collegamenti: [
            { testo: 'Tutte le funzioni per gli studi legali', a: '/per-avvocati' },
            { testo: 'Gestionale per studio legale: quali funzioni servono davvero', a: '/novita/gestionale-studio-legale-funzioni-che-servono' },
            { testo: 'Calcola la parcella gratis, senza account', a: '/strumenti/calcolo-parcella-avvocato' },
        ],
    },
].map(x => ({ ...x, percorso: `/soluzioni/${x.slug}` }))

export const soluzioneDaSlug = (slug) => SOLUZIONI.find(x => x.slug === slug) ?? null
