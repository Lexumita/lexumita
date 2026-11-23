// src/pages/TrovaProfessionistaScheda.jsx — la scheda di un professionista, con un indirizzo da condividere.
import { useEffect, useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import { Helmet } from 'react-helmet-async'
import { useTranslation } from 'react-i18next'
import { ArrowLeft, Loader2 } from 'lucide-react'
import SchedaCompleta from '@/components/scheda/SchedaCompleta'
import { schedaPubblica, nomeCompleto, PROFESSIONI } from '@/lib/schedaProfessionista'

export default function TrovaProfessionistaScheda() {
    const { t } = useTranslation('trova_professionista')
    const { slug } = useParams()
    const [scheda, setScheda] = useState(undefined)

    useEffect(() => {
        setScheda(undefined)
        schedaPubblica(slug).then(s => setScheda(s ?? null)).catch(() => setScheda(null))
    }, [slug])

    const nome = scheda ? nomeCompleto(scheda) : ''
    const professione = scheda ? (PROFESSIONI[scheda.professione]?.nome ?? '').toLowerCase() : ''

    return (
        <div className="min-h-screen bg-petrolio text-nebbia pt-20">
            {scheda && (
                <Helmet>
                    <title>{t('meta.title_scheda', { nome, professione, comune: scheda.comune })}</title>
                    <meta name="description" content={t('meta.description_scheda', { nome, professione, comune: scheda.comune })} />
                    <link rel="canonical" href={`https://www.lexum.it/trova-professionista/${scheda.slug}`} />
                </Helmet>
            )}
            <div className="max-w-5xl mx-auto px-6 py-10 space-y-8">
                <Link to="/trova-professionista" className="inline-flex items-center gap-1.5 font-body text-xs text-nebbia/45 hover:text-oro">
                    <ArrowLeft size={13} /> {t('scheda.torna')}
                </Link>
                {scheda === undefined ? (
                    <p className="flex items-center gap-2 font-body text-sm text-nebbia/40 py-16"><Loader2 size={16} className="animate-spin" /> {t('risultati.caricamento')}</p>
                ) : scheda === null ? (
                    <div className="bg-slate border border-white/5 p-10 text-center space-y-2">
                        <p className="font-display text-2xl text-nebbia/85">{t('scheda.non_trovata_titolo')}</p>
                        <p className="font-body text-sm text-nebbia/45">{t('scheda.non_trovata_testo')}</p>
                    </div>
                ) : (
                    <SchedaCompleta scheda={scheda} />
                )}
            </div>
        </div>
    )
}
