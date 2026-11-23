// src/components/scheda/MappaStudio.jsx
//
// La mappa di «Trova il tuo professionista»: OpenStreetMap con Leaflet, gratuita e senza chiavi.
// Leaflet si scarica solo quando una mappa compare (import dinamico): le altre pagine non lo pesano,
// e il testo pre-generato per Google non tocca «window».
//
// punti: [{ id, lat, lng, titolo }] · selezionato: id · onSeleziona(id)
// spostabile: il professionista trascina il segnaposto, o clicca sulla mappa → onSposta({ lat, lng })

import { useEffect, useRef, useState } from 'react'
import 'leaflet/dist/leaflet.css'
import './mappa.css'

const TESSERE = 'https://tile.openstreetmap.org/{z}/{x}/{y}.png'
const ATTRIBUZIONE = '&copy; <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap</a>'
const ITALIA = [[36.5, 6.6], [47.1, 18.6]]

export default function MappaStudio({
    punti = [], selezionato = null, onSeleziona, spostabile = false, onSposta,
    className = 'h-64', zoomSingolo = 15, etichetta = 'Mappa',
}) {
    const contenitore = useRef(null)
    const rif = useRef({ L: null, mappa: null, livello: null })
    const chiamate = useRef({ onSeleziona, onSposta })
    chiamate.current = { onSeleziona, onSposta }
    // Inquadra i punti di adesso: la richiama anche chi la vede comparire (sul telefono la mappa nasce nascosta)
    const inquadra = useRef(() => { })
    const [pronta, setPronta] = useState(false)

    // Validi e in ordine stabile: la mappa si ridisegna solo se cambiano davvero
    const validi = punti.filter(p => Number.isFinite(Number(p.lat)) && Number.isFinite(Number(p.lng)) && p.lat !== null && p.lng !== null)
    const chiave = validi.map(p => `${p.id}:${Number(p.lat).toFixed(6)},${Number(p.lng).toFixed(6)}`).join('|')

    useEffect(() => {
        let annullato = false
        let osservatore = null
        import('leaflet').then(({ default: L }) => {
            if (annullato || !contenitore.current) return
            const mappa = L.map(contenitore.current, { scrollWheelZoom: false, zoomSnap: 0.5 })
            L.tileLayer(TESSERE, { maxZoom: 19, attribution: ATTRIBUZIONE }).addTo(mappa)
            mappa.attributionControl.setPrefix(false)
            mappa.fitBounds(ITALIA)
            mappa.on('click', e => {
                if (chiamate.current.onSposta) chiamate.current.onSposta({ lat: e.latlng.lat, lng: e.latlng.lng })
            })
            rif.current = { L, mappa, livello: L.layerGroup().addTo(mappa) }
            const nascosta = () => !contenitore.current || contenitore.current.clientWidth === 0 || contenitore.current.clientHeight === 0
            let eraNascosta = nascosta()
            osservatore = new ResizeObserver(() => {
                mappa.invalidateSize()
                const ora = nascosta()
                if (eraNascosta && !ora) inquadra.current()
                eraNascosta = ora
            })
            osservatore.observe(contenitore.current)
            setPronta(true)
        })
        return () => {
            annullato = true
            osservatore?.disconnect()
            rif.current.mappa?.remove()
            rif.current = { L: null, mappa: null, livello: null }
        }
    }, [])

    useEffect(() => {
        const { L, mappa, livello } = rif.current
        if (!pronta || !L || !mappa) return
        livello.clearLayers()
        for (const p of validi) {
            const sel = p.id === selezionato
            const icona = L.divIcon({
                className: `lexum-pin${sel ? ' lexum-pin-sel' : ''}`,
                html: '<span></span>', iconSize: [26, 34], iconAnchor: [13, 32],
            })
            const segno = L.marker([Number(p.lat), Number(p.lng)], { icon: icona, draggable: spostabile, keyboard: true, title: p.titolo ?? '' })
            if (p.titolo) segno.bindTooltip(p.titolo, { direction: 'top', offset: [0, -30], className: 'lexum-etichetta' })
            segno.on('click', () => chiamate.current.onSeleziona?.(p.id))
            segno.on('dragend', () => {
                const { lat, lng } = segno.getLatLng()
                chiamate.current.onSposta?.({ lat, lng })
            })
            segno.addTo(livello)
        }
        inquadra.current = () => {
            if (!contenitore.current || contenitore.current.clientWidth === 0 || contenitore.current.clientHeight === 0) return
            if (validi.length === 1) mappa.setView([Number(validi[0].lat), Number(validi[0].lng)], zoomSingolo)
            else if (validi.length > 1) mappa.fitBounds(L.latLngBounds(validi.map(p => [Number(p.lat), Number(p.lng)])), { padding: [36, 36], maxZoom: 14 })
            else mappa.fitBounds(ITALIA)
        }
        inquadra.current()
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [pronta, chiave, selezionato, spostabile, zoomSingolo])

    return <div ref={contenitore} role="region" aria-label={etichetta} className={`lexum-mappa w-full border border-white/8 ${className}`} />
}
