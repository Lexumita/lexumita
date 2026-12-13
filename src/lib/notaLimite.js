// 13-12-2026: due aiuti per chi manda a Lex domande molto ampie o più documenti lunghi (decisione del 13/12, dopo una
// domanda con 5 allegati lunghi la cui risposta è arrivata alla lunghezza massima).
//  1. Prima dell'invio: sotto gli allegati, il consiglio di procedere una domanda alla volta.
//  2. Dopo: se la risposta arriva alla lunghezza massima, Lex la chiude con una nota su come proseguire.
// La nota fa parte del testo della risposta e resta nella conversazione salvata; il PDF la toglie.

const SEPARATORE = '\n\n---\n\n'

export function notaLimite(numeroDocumenti) {
    const consiglio = numeroDocumenti >= 2
        ? 'Con più documenti lunghi ti consigliamo una domanda alla volta, così Lex esamina ogni punto più a fondo.'
        : 'Per un\'analisi ancora più precisa ti consigliamo una domanda alla volta, così Lex esamina ogni punto più a fondo.'
    return `${SEPARATORE}*Questa risposta ha raggiunto la lunghezza massima. Per proseguire scrivi «continua» qui sotto: costa 1 credito. ${consiglio}*`
}

// Il testo della risposta senza la nota finale (per il PDF)
export function senzaNotaLimite(testo) {
    if (typeof testo !== 'string') return testo
    for (const nota of [notaLimite(2), notaLimite(0)]) {
        if (testo.endsWith(nota)) return testo.slice(0, -nota.length)
    }
    return testo
}

// Un passaggio indicizzato vale circa 1.400 caratteri (CHUNK_TARGET di analizza-documento): 25 passaggi sono circa
// 35.000 caratteri, una quindicina di pagine. Il 13/12 i 5 allegati erano 53.000 caratteri.
const SOGLIA_PASSAGGI_CONSIGLIO = 25

export function serveConsiglioAllegati(documenti) {
    if (!Array.isArray(documenti) || documenti.length < 2) return false
    return documenti.reduce((somma, d) => somma + (Number(d.n_chunk) || 0), 0) >= SOGLIA_PASSAGGI_CONSIGLIO
}

export const CONSIGLIO_ALLEGATI = 'Con più documenti lunghi Lex dà il meglio con una domanda precisa alla volta. Parti dal punto che ti preme di più, poi approfondisci gli altri nella stessa conversazione: i documenti restano allegati.'
