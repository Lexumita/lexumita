// src/pages/NovitaArticolo.jsx
//
// Vetrina, il singolo articolo della pagina Articoli. Il testo è markdown scritto
// dall'admin: react-markdown lo rende senza eseguire HTML.

import { useEffect, useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import { Helmet } from 'react-helmet-async'
import ReactMarkdown from 'react-markdown'
import { ArrowLeft, ArrowRight } from 'lucide-react'
import { articoloDaSlug, articoliCorrelati, firmaAutore, fmtDataLunga } from '@/lib/novita'
import { argomentoDaSlug } from '@/lib/argomenti'
import { paginaDaNormattiva } from '@/lib/costituzione'
import { IconaInstagram, IconaTikTok } from '@/components/Social'
import StaticoPronto from '@/components/StaticoPronto'

const SITO = 'https://www.lexum.it'

// «https://www.lexum.it/novita/…» → «/novita/…»: una pagina del sito, non un sito esterno
const percorsoInterno = (href) => /^https:\/\/(?:www\.)?lexum\.it(\/[^\s]*)?$/.exec(href ?? '')?.[1] ?? null

// Il markdown prende i caratteri del sito, non quelli di default del browser.
const TESTO = {
    h1: ({ children }) => <h2 className="font-display text-3xl font-light text-nebbia mt-10 mb-4">{children}</h2>,
    h2: ({ children }) => <h2 className="font-display text-2xl font-light text-nebbia mt-10 mb-4">{children}</h2>,
    h3: ({ children }) => <h3 className="font-display text-xl font-light text-nebbia mt-8 mb-3">{children}</h3>,
    p: ({ children }) => <p className="font-body text-base text-nebbia/70 leading-relaxed mb-5">{children}</p>,
    ul: ({ children }) => <ul className="list-disc pl-5 space-y-2 mb-5 font-body text-base text-nebbia/70">{children}</ul>,
    ol: ({ children }) => <ol className="list-decimal pl-5 space-y-2 mb-5 font-body text-base text-nebbia/70">{children}</ol>,
    li: ({ children }) => <li className="leading-relaxed">{children}</li>,
    strong: ({ children }) => <strong className="text-nebbia font-medium">{children}</strong>,
    // Gli articoli della Costituzione portano alla nostra pagina, che rimanda a Normattiva (08-11-2026).
    // I collegamenti a lexum.it restano nella stessa scheda (15-12-2026); gli altri siti si aprono a parte.
    a: ({ href, children }) => {
        const interna = paginaDaNormattiva(href) ?? percorsoInterno(href)
        if (interna) return <Link to={interna} className="text-oro hover:underline">{children}</Link>
        return <a href={href} target="_blank" rel="noreferrer noopener" className="text-oro hover:underline">{children}</a>
    },
    blockquote: ({ children }) => (
        <blockquote className="border-l-2 border-oro/40 pl-4 my-6 font-body text-base text-nebbia/50 italic">{children}</blockquote>
    ),
    code: ({ children }) => (
        <code className="px-1.5 py-0.5 bg-slate border border-white/10 font-mono text-sm text-salvia">{children}</code>
    ),
    pre: ({ children }) => (
        <pre className="bg-slate border border-white/5 p-4 overflow-x-auto mb-5 text-sm">{children}</pre>
    ),
    img: ({ src, alt }) => <img src={src} alt={alt ?? ''} loading="lazy" className="w-full border border-white/5 my-6" />,
    hr: () => <hr className="border-white/5 my-8" />,
}

// preArticolo e preCorrelati: già letti da chi prepara il testo dentro l'HTML (src/seo/entry-seo.jsx)
export default function NovitaArticolo({ preArticolo = null, preCorrelati = null }) {
    const { slug } = useParams()
    const [articolo, setArticolo] = useState(preArticolo)
    const [correlati, setCorrelati] = useState(preCorrelati ?? [])
    const [loading, setLoading] = useState(!preArticolo)

    useEffect(() => {
        setLoading(true)
        articoloDaSlug(slug).then(a => {
            setArticolo(a)
            setLoading(false)
            articoliCorrelati(a).then(setCorrelati)
        })
    }, [slug])

    if (loading) {
        return (
            <div className="min-h-screen bg-petrolio flex items-center justify-center pt-20">
                <span className="w-6 h-6 border-2 border-oro border-t-transparent rounded-full animate-spin" />
            </div>
        )
    }

    if (!articolo) {
        return (
            <div className="min-h-screen bg-petrolio text-nebbia pt-32 px-6">
                <div className="max-w-2xl mx-auto text-center">
                    <StaticoPronto />
                    <Helmet><meta name="robots" content="noindex, follow" /></Helmet>
                    <h1 className="font-display text-3xl font-light mb-3">Articolo non trovato</h1>
                    <p className="font-body text-sm text-nebbia/40 mb-8">Forse è stato spostato o non è più pubblicato.</p>
                    <Link to="/novita" className="inline-flex items-center gap-2 font-body text-sm text-oro hover:underline">
                        <ArrowLeft size={14} /> Torna alle novità
                    </Link>
                </div>
            </div>
        )
    }

    const url = `${SITO}/novita/${articolo.slug}`
    const immagine = articolo.copertina_url || `${SITO}/logo.png`
    const descrizione = articolo.sommario || `${articolo.titolo} — le novità di Lexum.`

    return (
        <div className="min-h-screen bg-petrolio text-nebbia overflow-x-hidden pt-20">
            <StaticoPronto />
            <Helmet>
                <title>{`${articolo.titolo} — Lexum`}</title>
                <meta name="description" content={descrizione} />
                <link rel="canonical" href={url} />

                <meta property="og:type" content="article" />
                <meta property="og:url" content={url} />
                <meta property="og:title" content={articolo.titolo} />
                <meta property="og:description" content={descrizione} />
                <meta property="og:image" content={immagine} />
                <meta property="og:locale" content="it_IT" />

                <meta name="twitter:card" content="summary_large_image" />
                <meta name="twitter:title" content={articolo.titolo} />
                <meta name="twitter:description" content={descrizione} />
                <meta name="twitter:image" content={immagine} />
            </Helmet>

            <article className="max-w-3xl mx-auto px-6 pt-12 pb-24">
                <Link to="/novita" className="inline-flex items-center gap-2 font-body text-sm text-nebbia/40 hover:text-oro transition-colors mb-8">
                    <ArrowLeft size={14} /> Articoli
                </Link>

                <div className="flex flex-wrap items-center gap-2 mb-4">
                    {articolo.categoria && (
                        <span className="font-body text-xs px-2 py-0.5 border border-salvia/30 text-salvia bg-salvia/10">
                            {articolo.categoria}
                        </span>
                    )}
                    {(articolo.argomenti ?? []).map(argomentoDaSlug).filter(Boolean).map(x => (
                        <Link key={x.slug} to={`/novita/argomento/${x.slug}`}
                            className="font-body text-xs px-2 py-0.5 border border-white/10 text-nebbia/50 hover:border-oro/30 hover:text-oro transition-colors">
                            {x.nome}
                        </Link>
                    ))}
                    <span className="font-body text-xs text-nebbia/30">
                        {fmtDataLunga(articolo.pubblicato_il)} · {firmaAutore(articolo.autore)}
                    </span>
                </div>

                <h1 className="font-display text-4xl md:text-5xl font-light leading-[1.15] mb-6">{articolo.titolo}</h1>

                {articolo.sommario && (
                    <p className="font-body text-lg text-nebbia/50 leading-relaxed mb-8">{articolo.sommario}</p>
                )}

                {articolo.copertina_url && (
                    <img src={articolo.copertina_url} alt="" className="w-full border border-white/5 mb-10" />
                )}

                <ReactMarkdown components={TESTO}>{articolo.contenuto ?? ''}</ReactMarkdown>

                {/* Il post collegato: compare solo se l'admin ha messo il collegamento */}
                {(articolo.instagram_url || articolo.tiktok_url) && (
                    <div className="mt-12 flex flex-col sm:flex-row sm:items-center gap-3">
                        <p className="font-body text-sm text-nebbia/40">Ne parliamo anche sui social:</p>
                        <div className="flex flex-wrap gap-2">
                            {articolo.instagram_url && (
                                <a href={articolo.instagram_url} target="_blank" rel="noopener noreferrer"
                                    className="inline-flex items-center gap-2 px-4 py-2 border border-oro/30 text-oro font-body text-sm hover:bg-oro/10 transition-colors">
                                    <IconaInstagram size={15} /> Guarda il post su Instagram
                                </a>
                            )}
                            {articolo.tiktok_url && (
                                <a href={articolo.tiktok_url} target="_blank" rel="noopener noreferrer"
                                    className="inline-flex items-center gap-2 px-4 py-2 border border-oro/30 text-oro font-body text-sm hover:bg-oro/10 transition-colors">
                                    <IconaTikTok size={15} /> Guarda il video su TikTok
                                </a>
                            )}
                        </div>
                    </div>
                )}

                <div className="mt-14 pt-8 border-t border-white/5 flex flex-col sm:flex-row items-center justify-between gap-4">
                    <p className="font-body text-sm text-nebbia/40">Vuoi provare Lexum nel tuo studio?</p>
                    <Link
                        to="/registrati"
                        className="flex items-center gap-2 px-6 py-3 bg-oro text-petrolio font-body text-sm font-medium hover:bg-oro/90 transition-colors"
                    >
                        Inizia ora <ArrowRight size={14} />
                    </Link>
                </div>

                {correlati.length > 0 && (
                    <div className="mt-14">
                        <p className="font-body text-xs text-nebbia/30 tracking-[0.25em] uppercase mb-4">Leggi anche</p>
                        <ul className="space-y-3">
                            {correlati.map(c => (
                                <li key={c.slug}>
                                    <Link to={`/novita/${c.slug}`} className="font-display text-lg font-light text-nebbia hover:text-oro transition-colors">
                                        {c.titolo}
                                    </Link>
                                </li>
                            ))}
                        </ul>
                    </div>
                )}
            </article>
        </div>
    )
}
