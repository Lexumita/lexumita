// src/lib/schedaProfessionista.js
//
// «Trova il tuo professionista» (23-11-2026): la scheda pubblica di avvocati e commercialisti.
// Il professionista la compila nella sua area, la guarda in anteprima, paga l'abbonamento
// (10 €/mese o 99 €/anno, rinnovo automatico con Tagadapay) e la rende visibile a tutti.
// Compare solo chi ha i documenti verificati, la scheda completa e l'abbonamento valido:
// lo controlla il database (scheda_stato, trova_professionisti), non il browser.

import { supabase, callEdgeFunction } from '@/lib/supabase'

export const BUCKET_FOTO = 'schede-professionisti'
export const CODICI_PRODOTTO = ['scheda_mese', 'scheda_anno']
export const MAX_AREE = 6
export const MAX_PRESENTAZIONE = 800

export const PROFESSIONI = {
    avvocato: {
        nome: 'Avvocato', plurale: 'Avvocati', titoli: ['Avv.', 'Prof. Avv.'],
        ordine: 'Es. Ordine degli Avvocati di Milano',
    },
    commercialista: {
        nome: 'Commercialista', plurale: 'Commercialisti', titoli: ['Dott.', 'Dott.ssa', 'Rag.', 'Prof.'],
        ordine: 'Es. Ordine dei Dottori Commercialisti di Milano',
    },
}

// Settori di attività: per gli avvocati «specialista» è un titolo che rilascia il CNF (DM 144/2015),
// quindi qui si parla di aree in cui si lavora, non di specializzazioni.
export const AREE = {
    avvocato: [
        ['civile', 'Diritto civile'],
        ['famiglia', 'Famiglia e minori'],
        ['successioni', 'Successioni ed eredità'],
        ['lavoro', 'Diritto del lavoro'],
        ['penale', 'Diritto penale'],
        ['amministrativo', 'Diritto amministrativo'],
        ['tributario', 'Diritto tributario'],
        ['societario', 'Diritto commerciale e societario'],
        ['immobiliare', 'Immobili, locazioni e condominio'],
        ['recupero_crediti', 'Recupero crediti'],
        ['risarcimento', 'Risarcimento danni e infortunistica'],
        ['sanitaria', 'Responsabilità medica'],
        ['consumatori', 'Tutela dei consumatori'],
        ['bancario', 'Diritto bancario e finanziario'],
        ['previdenza', 'Previdenza e assistenza'],
        ['immigrazione', 'Immigrazione e cittadinanza'],
        ['privacy', 'Privacy e protezione dei dati'],
        ['proprieta_intellettuale', 'Marchi, brevetti e diritto d\'autore'],
        ['crisi', 'Crisi d\'impresa e sovraindebitamento'],
        ['ue', 'Diritto internazionale e dell\'Unione europea'],
    ],
    commercialista: [
        ['contabilita', 'Contabilità e bilancio'],
        ['dichiarazioni', 'Dichiarazioni dei redditi'],
        ['partite_iva', 'Partite IVA e regime forfettario'],
        ['iva', 'IVA e adempimenti'],
        ['societa', 'Costituzione e gestione di società'],
        ['paghe', 'Paghe e contributi'],
        ['contenzioso', 'Contenzioso tributario'],
        ['revisione', 'Revisione legale'],
        ['crisi', 'Crisi d\'impresa'],
        ['successioni', 'Successioni'],
        ['agevolazioni', 'Startup, bandi e agevolazioni'],
        ['internazionale', 'Fiscalità internazionale'],
        ['terzo_settore', 'Enti del terzo settore'],
    ],
}

export const LINGUE = ['Inglese', 'Francese', 'Tedesco', 'Spagnolo', 'Portoghese', 'Rumeno', 'Albanese', 'Arabo', 'Cinese', 'Russo', 'Ucraino']

// Province italiane (sigla → nome), per cercare «Milano» e trovare anche chi sta a Sesto San Giovanni (MI)
export const PROVINCE = {
    AG: 'Agrigento', AL: 'Alessandria', AN: 'Ancona', AO: 'Aosta', AP: 'Ascoli Piceno', AQ: 'L\'Aquila',
    AR: 'Arezzo', AT: 'Asti', AV: 'Avellino', BA: 'Bari', BG: 'Bergamo', BI: 'Biella', BL: 'Belluno',
    BN: 'Benevento', BO: 'Bologna', BR: 'Brindisi', BS: 'Brescia', BT: 'Barletta-Andria-Trani', BZ: 'Bolzano',
    CA: 'Cagliari', CB: 'Campobasso', CE: 'Caserta', CH: 'Chieti', CI: 'Sulcis Iglesiente', CL: 'Caltanissetta',
    CN: 'Cuneo', CO: 'Como', CR: 'Cremona', CS: 'Cosenza', CT: 'Catania', CZ: 'Catanzaro', EN: 'Enna',
    FC: 'Forlì-Cesena', FE: 'Ferrara', FG: 'Foggia', FI: 'Firenze', FM: 'Fermo', FR: 'Frosinone', GE: 'Genova',
    GO: 'Gorizia', GR: 'Grosseto', IM: 'Imperia', IS: 'Isernia', KR: 'Crotone', LC: 'Lecco', LE: 'Lecce',
    LI: 'Livorno', LO: 'Lodi', LT: 'Latina', LU: 'Lucca', MB: 'Monza e Brianza', MC: 'Macerata', ME: 'Messina',
    MI: 'Milano', MN: 'Mantova', MO: 'Modena', MS: 'Massa-Carrara', MT: 'Matera', NA: 'Napoli', NO: 'Novara',
    NU: 'Nuoro', OG: 'Ogliastra', OR: 'Oristano', OT: 'Gallura Nord-Est Sardegna', PA: 'Palermo', PC: 'Piacenza',
    PD: 'Padova', PE: 'Pescara', PG: 'Perugia', PI: 'Pisa', PN: 'Pordenone', PO: 'Prato', PR: 'Parma',
    PT: 'Pistoia', PU: 'Pesaro e Urbino', PV: 'Pavia', PZ: 'Potenza', RA: 'Ravenna', RC: 'Reggio Calabria',
    RE: 'Reggio Emilia', RG: 'Ragusa', RI: 'Rieti', RM: 'Roma', RN: 'Rimini', RO: 'Rovigo', SA: 'Salerno',
    SI: 'Siena', SO: 'Sondrio', SP: 'La Spezia', SR: 'Siracusa', SS: 'Sassari', SU: 'Sud Sardegna', SV: 'Savona',
    TA: 'Taranto', TE: 'Teramo', TN: 'Trento', TO: 'Torino', TP: 'Trapani', TR: 'Terni', TS: 'Trieste',
    TV: 'Treviso', UD: 'Udine', VA: 'Varese', VB: 'Verbano-Cusio-Ossola', VC: 'Vercelli', VE: 'Venezia',
    VI: 'Vicenza', VR: 'Verona', VS: 'Medio Campidano', VT: 'Viterbo', VV: 'Vibo Valentia',
}

export const SCHEDA_VUOTA = {
    titolo: '', nome: '', cognome: '', studio: '', ordine: '', anno_iscrizione: '',
    aree: [], presentazione: '', lingue: [],
    indirizzo: '', civico: '', cap: '', comune: '', provincia: '', lat: null, lng: null, online: false,
    telefono: '', email: '', sito: '', foto_path: null,
}

// La scheda nuova parte dai dati del profilo: nome, studio, ordine, indirizzo e telefono ci sono già.
export function schedaDalProfilo(profilo, professione) {
    const anno = profilo?.data_iscrizione_albo ? String(profilo.data_iscrizione_albo).slice(0, 4) : ''
    return {
        ...SCHEDA_VUOTA,
        titolo: PROFESSIONI[professione]?.titoli[0] ?? '',
        nome: profilo?.nome ?? '', cognome: profilo?.cognome ?? '', studio: profilo?.studio ?? '',
        ordine: profilo?.foro ? (professione === 'avvocato' && !/ordine/i.test(profilo.foro) ? `Ordine degli Avvocati di ${profilo.foro}` : profilo.foro) : '',
        anno_iscrizione: anno,
        indirizzo: profilo?.indirizzo ?? '', civico: profilo?.numero_civico ?? '', cap: profilo?.cap ?? '',
        comune: profilo?.comune ?? '', provincia: (profilo?.provincia ?? '').toUpperCase(),
        telefono: profilo?.telefono ?? '',
    }
}

// Quale professione ha chi compila: il ruolo se è già professionista, altrimenti quella dichiarata alla verifica.
export function professioneDi(profilo) {
    if (['avvocato', 'commercialista'].includes(profilo?.role)) return profilo.role
    if (['avvocato', 'commercialista'].includes(profilo?.tipo_richiesta)) return profilo.tipo_richiesta
    return null
}

export function nomeAreaDi(professione, codice) {
    return (AREE[professione] ?? []).find(([c]) => c === codice)?.[1] ?? codice
}

export function nomeCompleto(s) {
    return [s?.titolo, s?.nome, s?.cognome].filter(Boolean).join(' ').trim()
}

export function iniziali(s) {
    return `${(s?.nome ?? '').trim()[0] ?? ''}${(s?.cognome ?? '').trim()[0] ?? ''}`.toUpperCase() || '·'
}

export function nomeProvincia(sigla) {
    return PROVINCE[(sigla ?? '').toUpperCase()] ?? ''
}

export function rigaIndirizzo(s) {
    const via = [s?.indirizzo, s?.civico].filter(Boolean).join(' ')
    const luogo = [s?.cap, s?.comune].filter(Boolean).join(' ') + (s?.provincia ? ` (${s.provincia.toUpperCase()})` : '')
    return [via, luogo.trim()].filter(Boolean).join(', ')
}

export function linkIndicazioni(s) {
    if (s?.lat != null && s?.lng != null) return `https://www.google.com/maps/dir/?api=1&destination=${s.lat},${s.lng}`
    return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(rigaIndirizzo(s))}`
}

export function sitoConProtocollo(sito) {
    const s = (sito ?? '').trim()
    if (!s) return ''
    return /^https?:\/\//i.test(s) ? s : `https://${s}`
}

export function sitoSenzaProtocollo(sito) {
    return (sito ?? '').trim().replace(/^https?:\/\//i, '').replace(/\/$/, '')
}

export function fotoUrl(path) {
    if (!path) return null
    return supabase.storage.from(BUCKET_FOTO).getPublicUrl(path).data?.publicUrl ?? null
}

// Gli stessi controlli li rifà il database prima di rendere visibile la scheda (scheda_stato).
export function campiMancanti(s) {
    const manca = []
    if (!s?.nome?.trim() || !s?.cognome?.trim()) manca.push('nome e cognome')
    if (!s?.ordine?.trim()) manca.push('ordine di appartenenza')
    if (!(s?.aree?.length > 0)) manca.push('almeno un\'area di attività')
    if (!s?.indirizzo?.trim() || !s?.comune?.trim() || !s?.provincia?.trim()) manca.push('indirizzo dello studio')
    if (s?.lat == null || s?.lng == null) manca.push('posizione sulla mappa')
    return manca
}

export function normalizza(t) {
    return (t ?? '').toString().normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().trim()
}

// La ricerca pubblica: luogo (comune, provincia o sigla), area di attività, nome o studio.
export function filtraElenco(elenco, { professione, luogo, area, testo }) {
    const l = normalizza(luogo)
    const q = normalizza(testo)
    return (elenco ?? []).filter(s => {
        if (professione && s.professione !== professione) return false
        if (area && !(s.aree ?? []).includes(area)) return false
        if (l) {
            const sigla = (s.provincia ?? '').toUpperCase()
            const campi = [s.comune, sigla, nomeProvincia(sigla), s.cap].map(normalizza)
            if (!campi.some(c => c && (c === l || c.startsWith(l)))) return false
        }
        if (q) {
            const campi = [nomeCompleto(s), s.studio].map(normalizza)
            if (!campi.some(c => c.includes(q))) return false
        }
        return true
    })
}

// La posizione dello studio da OpenStreetMap (Nominatim, gratuito): una richiesta al clic,
// mai a ogni tasto, come chiedono le sue regole d'uso.
export async function cercaSullaMappa(s) {
    const prova = async (parametri) => {
        const url = `https://nominatim.openstreetmap.org/search?format=jsonv2&limit=1&countrycodes=it&accept-language=it&${parametri}`
        const res = await fetch(url, { headers: { Accept: 'application/json' } })
        if (!res.ok) return null
        const [primo] = await res.json()
        return primo ? { lat: Number(primo.lat), lng: Number(primo.lon) } : null
    }
    const via = [s?.civico, s?.indirizzo].filter(Boolean).join(' ').trim()
    const strutturata = new URLSearchParams({
        ...(via ? { street: via } : {}), ...(s?.comune ? { city: s.comune } : {}),
        ...(s?.cap ? { postalcode: s.cap } : {}), country: 'Italia',
    })
    return (await prova(strutturata.toString()))
        ?? (await prova(`q=${encodeURIComponent(rigaIndirizzo(s) + ', Italia')}`))
}

// Foto quadrata, 480 px, in WebP: leggera e uguale per tutti.
async function fotoQuadrata(file) {
    const immagine = await createImageBitmap(file)
    const lato = Math.min(immagine.width, immagine.height)
    const tela = document.createElement('canvas')
    tela.width = 480
    tela.height = 480
    tela.getContext('2d').drawImage(immagine, (immagine.width - lato) / 2, (immagine.height - lato) / 2, lato, lato, 0, 0, 480, 480)
    return await new Promise(ok => tela.toBlob(ok, 'image/webp', 0.86))
}

export async function caricaFoto(userId, file) {
    const blob = await fotoQuadrata(file)
    const percorso = `${userId}/foto-${Date.now()}.webp`
    const { error } = await supabase.storage.from(BUCKET_FOTO).upload(percorso, blob, { contentType: 'image/webp', cacheControl: '31536000', upsert: false })
    if (error) throw error
    return percorso
}

export async function eliminaFoto(percorso) {
    if (!percorso) return
    await supabase.storage.from(BUCKET_FOTO).remove([percorso])
}

// ─── Letture e scritture ────────────────────────────────────────

export async function leggiMiaScheda(userId) {
    const { data, error } = await supabase.from('schede_professionisti').select('*').eq('user_id', userId).maybeSingle()
    if (error) throw error
    return data
}

export const CAMPI_SCRIVIBILI = ['titolo', 'nome', 'cognome', 'studio', 'ordine', 'anno_iscrizione', 'aree', 'presentazione', 'lingue',
    'indirizzo', 'civico', 'cap', 'comune', 'provincia', 'lat', 'lng', 'online', 'telefono', 'email', 'sito', 'foto_path']

// Per sapere se ci sono modifiche non salvate
export function impronta(s) {
    return JSON.stringify(CAMPI_SCRIVIBILI.map(c => {
        const v = s?.[c]
        if (Array.isArray(v)) return v
        if (v === null || v === undefined) return ''
        return typeof v === 'number' ? String(v) : v
    }))
}

// La riga del database pronta per il modulo (niente null nei campi di testo)
export function perModulo(riga) {
    const s = { ...SCHEDA_VUOTA, ...(riga ?? {}) }
    for (const c of ['titolo', 'nome', 'cognome', 'studio', 'ordine', 'presentazione', 'indirizzo', 'civico', 'cap', 'comune', 'provincia', 'telefono', 'email', 'sito']) {
        s[c] = s[c] ?? ''
    }
    s.anno_iscrizione = s.anno_iscrizione ? String(s.anno_iscrizione) : ''
    s.aree = s.aree ?? []
    s.lingue = s.lingue ?? []
    s.online = !!s.online
    return s
}

export async function salvaScheda(userId, s) {
    const riga = { user_id: userId }
    for (const c of CAMPI_SCRIVIBILI) riga[c] = s[c]
    riga.anno_iscrizione = s.anno_iscrizione ? Number(s.anno_iscrizione) : null
    riga.provincia = (s.provincia ?? '').toUpperCase().trim()
    for (const c of ['titolo', 'nome', 'cognome', 'studio', 'ordine', 'presentazione', 'indirizzo', 'civico', 'cap', 'comune', 'telefono', 'email', 'sito']) {
        riga[c] = (riga[c] ?? '').toString().trim()
    }
    const { data, error } = await supabase.from('schede_professionisti').upsert(riga, { onConflict: 'user_id' }).select().single()
    if (error) throw error
    return data
}

export async function impostaVisibile(userId, visibile) {
    const { data, error } = await supabase.from('schede_professionisti').update({ visibile }).eq('user_id', userId).select().single()
    if (error) throw error
    return data
}

export async function statoScheda() {
    const { data, error } = await supabase.rpc('scheda_stato')
    if (error) throw error
    return data
}

export async function prodottiScheda() {
    const { data, error } = await supabase.from('prodotti').select('id, codice, nome, prezzo, durata_mesi')
        .in('codice', CODICI_PRODOTTO).eq('attivo', true).order('prezzo')
    if (error) throw error
    return data ?? []
}

export async function richiesteRicevute() {
    const { data, error } = await supabase.from('contatti_professionisti')
        .select('id, nome, cognome, email, telefono, messaggio, creato_il, letto_il').order('creato_il', { ascending: false }).limit(100)
    if (error) throw error
    return data ?? []
}

// Aperta la scheda «Messaggi dalla scheda», quelli nuovi risultano letti
export async function segnaMessaggiLetti() {
    const { error } = await supabase.from('contatti_professionisti').update({ letto_il: new Date().toISOString() }).is('letto_il', null)
    if (error) throw error
}

export async function elencoPubblico() {
    const { data, error } = await supabase.rpc('trova_professionisti')
    if (error) throw error
    return data ?? []
}

export async function schedaPubblica(slug) {
    const { data, error } = await supabase.rpc('scheda_professionista_pubblica', { p_slug: slug })
    if (error) throw error
    return Array.isArray(data) ? (data[0] ?? null) : data
}

// Il modulo «Scrivi» (27-11-2026): senza registrazione, ma con nome, cognome, telefono ed email obbligatori
// e un codice di 6 cifre mandato all'email. La richiesta arriva al professionista solo dopo la conferma:
// così niente contatti con email inventate. «sito_web» è la trappola per i programmi automatici: un umano
// non la vede e non la riempie.
//   fase 'richiesta' → { ok, richiesta_id }      (il server salva la richiesta e manda il codice)
//   fase 'conferma'  → { ok } | { ok:false, error } (codice giusto: la richiesta parte)
//   fase 'rimanda'   → { ok }                     (un codice nuovo, al massimo uno al minuto)
export async function chiediCodiceContatto({ slug, nome, cognome, email, telefono, messaggio, sito_web }) {
    return await callEdgeFunction('contatta-professionista', { fase: 'richiesta', slug, nome, cognome, email, telefono, messaggio, sito_web })
}

export async function confermaContatto(richiestaId, codice) {
    return await callEdgeFunction('contatta-professionista', { fase: 'conferma', richiesta_id: richiestaId, codice })
}

export async function rimandaCodiceContatto(richiestaId) {
    return await callEdgeFunction('contatta-professionista', { fase: 'rimanda', richiesta_id: richiestaId })
}

export function emailValida(email) {
    return /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test((email ?? '').trim())
}

export function messaggioErrore(err) {
    const testo = `${err?.message ?? ''} ${err?.details ?? ''}`
    if (/SCHEDA_NON_PUBBLICABILE/.test(testo)) return 'La scheda non si può ancora rendere visibile: guarda cosa manca qui sopra.'
    if (/Failed to fetch|NetworkError/i.test(testo)) return 'Connessione assente: riprova tra poco.'
    return 'Qualcosa non ha funzionato. Riprova tra poco.'
}
