// src/components/scheda/FotoProfessionista.jsx — la foto della scheda, o le iniziali se non c'è.
import { fotoUrl, iniziali, nomeCompleto } from '@/lib/schedaProfessionista'

export default function FotoProfessionista({ scheda, fotoLocale = null, className = 'w-16 h-16', testo = 'text-xl' }) {
    const url = fotoLocale ?? fotoUrl(scheda?.foto_path)
    if (url) {
        return <img src={url} alt={nomeCompleto(scheda)} loading="lazy" className={`${className} object-cover border border-oro/25 shrink-0 bg-petrolio`} />
    }
    return (
        <div aria-hidden="true" className={`${className} flex items-center justify-center border border-oro/25 bg-oro/5 text-oro font-display ${testo} shrink-0`}>
            {iniziali(scheda)}
        </div>
    )
}
