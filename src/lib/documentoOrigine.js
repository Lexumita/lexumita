// src/lib/documentoOrigine.js
//
// 07-10-2026: una risposta di Lex salvata (ricerche, tipo ricerca_ai) ricorda il documento da cui è nata.
//   ricerche.archivio_documento_id → il documento dell'archivio (diventa NULL se lo si elimina dall'archivio)
//   ricerche.documento_origine     → fotografia { nome, archivio_documento_id } che resta anche dopo
// Il database completa da solo la fotografia e rifiuta un documento che chi salva non può vedere.
// Lex sull'etichetta legge anche questi documenti (cerca_archivio_etichetta).

// 11-12-2026: fino a 5 file per domanda. Con due o più file la fotografia porta anche l'elenco
//   documento_origine.documenti = [{ nome, archivio_documento_id }] (archivio_documento_id null = non salvato)
// La colonna archivio_documento_id e la fotografia { nome } restano quelle del primo file, come prima: chi legge solo
// quelle (versioni precedenti dell'app) vede il primo documento. Anche ogni id dell'elenco il database lo accetta solo
// se chi salva può vedere quel documento, e Lex sull'etichetta legge anche quelli. Con un file solo nulla cambia.
export const MAX_DOCUMENTI_PER_DOMANDA = 5

// Campi da aggiungere all'insert di una ricerca nata da documenti allegati in Banca Dati.
// documento = { archivioId, nome } del primo file; con due o più file anche documenti: [{ archivioId, nome }]
export function campiDocumentoOrigine(documento) {
    if (!documento?.nome && !documento?.archivioId) return {}
    const elenco = Array.isArray(documento.documenti) ? documento.documenti.slice(0, MAX_DOCUMENTI_PER_DOMANDA) : []
    if (elenco.length >= 2) {
        return {
            archivio_documento_id: documento.archivioId ?? null,
            documento_origine: {
                nome: documento.nome ?? null,
                // il database lo aggiunge da sé quando nasce la riga; qui serve a chi la riscrive dopo (salvataggio
                // in archivio di un altro file della domanda), perché resti anche se il primo file si elimina
                ...(documento.archivioId ? { archivio_documento_id: documento.archivioId } : {}),
                documenti: elenco.map(d => ({ nome: d.nome ?? null, archivio_documento_id: d.archivioId ?? null })),
            },
        }
    }
    return {
        archivio_documento_id: documento.archivioId ?? null,
        documento_origine: { nome: documento.nome ?? null },
    }
}

// La fotografia da passare a campiDocumentoOrigine per i file usati da una domanda ([{ archivioId, nome }])
export function origineDaDocumenti(usati) {
    if (!Array.isArray(usati) || usati.length === 0) return null
    const [primo] = usati
    if (usati.length === 1) return { archivioId: primo.archivioId ?? null, nome: primo.nome }
    return {
        archivioId: primo.archivioId ?? null,
        nome: primo.nome,
        documenti: usati.map(d => ({ archivioId: d.archivioId ?? null, nome: d.nome })),
    }
}

// Colonne da leggere insieme alla ricerca per mostrare il badge
export const COLONNE_DOCUMENTO_ORIGINE =
    'archivio_documento_id, documento_origine, archivio_documento:archivio_documento_id(id, titolo)'

// null = nessun documento; 'presente' = si apre dall'archivio; 'eliminato'; 'non_salvato' = letto da Lex ma mai
// salvato nell'archivio
export function statoDocumentoOrigine(ricerca) {
    const foto = ricerca?.documento_origine ?? null
    if (!foto && !ricerca?.archivio_documento_id) return null
    const nome = ricerca?.archivio_documento?.titolo || foto?.nome || null
    if (ricerca.archivio_documento_id) return { stato: 'presente', id: ricerca.archivio_documento_id, nome }
    if (foto?.archivio_documento_id) return { stato: 'eliminato', nome }
    return { stato: 'non_salvato', nome }
}

// 11-12-2026: una risposta nata da due o più file: un elemento per file, nell'ordine della domanda.
// null se la fotografia non ha l'elenco (un file solo: vale statoDocumentoOrigine).
//   visibili = Map id → titolo dei documenti d'archivio dell'elenco che chi guarda vede ancora (undefined = non
//   ancora controllato: il file si mostra col suo nome, senza collegamento)
// Il primo file segue la colonna archivio_documento_id, come statoDocumentoOrigine.
export function statiDocumentiOrigine(ricerca, visibili) {
    const elenco = ricerca?.documento_origine?.documenti
    if (!Array.isArray(elenco) || elenco.length === 0) return null
    return elenco.slice(0, MAX_DOCUMENTI_PER_DOMANDA).map((d, i) => {
        const id = typeof d?.archivio_documento_id === 'string' ? d.archivio_documento_id : null
        if (i === 0 && id && id === ricerca.documento_origine?.archivio_documento_id) {
            return statoDocumentoOrigine({ ...ricerca, documento_origine: { ...ricerca.documento_origine, nome: d?.nome ?? ricerca.documento_origine?.nome } })
        }
        const nome = d?.nome || null
        if (!id) return { stato: 'non_salvato', nome }
        if (!visibili) return { stato: 'in_controllo', nome }
        if (visibili.has(id)) return { stato: 'presente', id, nome: visibili.get(id) || nome }
        return { stato: 'eliminato', nome }
    })
}

// Gli id d'archivio dell'elenco da controllare (tutti tranne il primo file, che segue la colonna)
export function idDaControllare(ricerca) {
    const elenco = ricerca?.documento_origine?.documenti
    if (!Array.isArray(elenco)) return []
    const colonna = ricerca.documento_origine?.archivio_documento_id ?? null
    return [...new Set(elenco.slice(0, MAX_DOCUMENTI_PER_DOMANDA)
        .map((d, i) => (typeof d?.archivio_documento_id === 'string' && !(i === 0 && d.archivio_documento_id === colonna)
            ? d.archivio_documento_id : null))
        .filter(Boolean))]
}
