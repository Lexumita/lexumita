// src/pages/Soluzione.jsx
//
// 15-12-2026: le pagine per chi cerca di comprare («gestionale studio legale»…), come su lexum.ch.
// Risposta diretta, cosa comprende, domande frequenti e la prova gratuita. Niente prezzi e niente confronti
// con altri prodotti (sua scelta). Testi ed elenco in src/lib/soluzioni.js.
import { Link, Navigate, useParams } from 'react-router-dom'
import { ArrowRight } from 'lucide-react'
import { TestataPagina } from '@/components/strumenti/Pagina'
import { COMUNE as c, soluzioneDaSlug } from '@/lib/soluzioni'

const BOTTONE = 'inline-flex items-center gap-2 px-6 py-3 bg-oro text-petrolio font-body text-sm font-medium hover:bg-oro/90 transition-colors'

export default function Soluzione() {
    const { pagina } = useParams()
    const d = soluzioneDaSlug(pagina)
    if (!d) return <Navigate to="/" replace />

    return (
        <div className="min-h-screen bg-petrolio text-nebbia overflow-x-hidden pt-20">
            <TestataPagina percorso={d.percorso} titolo={d.metaTitolo} descrizione={d.metaDescrizione} />

            <section className="relative overflow-hidden">
                <div className="absolute inset-0 pointer-events-none">
                    <div className="absolute top-0 right-1/4 w-[420px] h-[420px] bg-oro/[0.05] rounded-full blur-3xl" />
                </div>
                <div className="relative max-w-4xl mx-auto px-6 pt-16 pb-12 text-center">
                    <p className="font-body text-xs text-oro/60 tracking-[0.3em] uppercase mb-4">{d.etichetta}</p>
                    <h1 className="font-display text-4xl md:text-5xl font-light leading-[1.1] mb-5">
                        {d.titolo} <span className="text-oro">{d.evidenza}</span>
                    </h1>
                    <p className="font-body text-base text-nebbia/60 leading-relaxed max-w-2xl mx-auto">{d.risposta}</p>
                    <div className="flex flex-wrap justify-center gap-3 mt-8">
                        <Link to="/registrati" className={BOTTONE}>{c.prova} <ArrowRight size={14} /></Link>
                    </div>
                    <p className="font-body text-xs text-nebbia/35 mt-4">{c.provaNota}</p>
                </div>
            </section>

            <section className="max-w-5xl mx-auto px-6 pb-16">
                <h2 className="font-display text-3xl font-light text-center mb-8">{d.puntiTitolo}</h2>
                <div className="grid md:grid-cols-2 gap-4">
                    {d.punti.map(p => (
                        <div key={p.titolo} className="bg-slate border border-white/5 p-6">
                            <h3 className="font-display text-xl text-nebbia mb-2">{p.titolo}</h3>
                            <p className="font-body text-sm text-nebbia/55 leading-relaxed">{p.testo}</p>
                        </div>
                    ))}
                </div>
            </section>

            <section className="max-w-3xl mx-auto px-6 pb-16">
                <h2 className="font-display text-3xl font-light text-center mb-8">{c.domande}</h2>
                <div className="space-y-3">
                    {d.domande.map(q => (
                        <details key={q.d} className="group bg-slate border border-white/5 p-5">
                            <summary className="cursor-pointer font-body text-sm text-nebbia list-none flex justify-between gap-4">
                                {q.d} <span className="text-oro group-open:rotate-45 transition-transform">+</span>
                            </summary>
                            <p className="font-body text-sm text-nebbia/55 leading-relaxed mt-3">{q.r}</p>
                        </details>
                    ))}
                </div>
            </section>

            <section className="max-w-3xl mx-auto px-6 pb-16">
                <h2 className="font-display text-2xl font-light mb-4">{c.daLeggere}</h2>
                <ul className="space-y-2">
                    {d.collegamenti.map(l => (
                        <li key={l.a}>
                            <Link to={l.a} className="inline-flex items-center gap-2 font-body text-sm text-oro hover:text-oro/80">
                                <ArrowRight size={13} /> {l.testo}
                            </Link>
                        </li>
                    ))}
                </ul>
            </section>

            <section className="max-w-3xl mx-auto px-6 pb-24 text-center">
                <h2 className="font-display text-3xl font-light mb-4">{c.ctaTitolo} <span className="text-oro">{c.ctaEvidenza}</span></h2>
                <p className="font-body text-sm text-nebbia/50 leading-relaxed mb-7">{c.ctaTesto}</p>
                <Link to="/registrati" className={BOTTONE}>{c.prova} <ArrowRight size={14} /></Link>
            </section>
        </div>
    )
}
