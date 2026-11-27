// supabase/functions/contatta-professionista/index.ts
//
// Il modulo «Scrivi» di «Trova il tuo professionista» (27-11-2026). Si scrive senza registrarsi, ma con
// nome, cognome, email, telefono e un codice di 6 cifre mandato all'email: la richiesta arriva al
// professionista solo dopo la conferma. Così niente contatti con email inventate.
//
//   { fase: 'richiesta', slug, nome, cognome, email, telefono, messaggio, sito_web } → { ok, richiesta_id }
//   { fase: 'conferma', richiesta_id, codice }                                       → { ok }
//   { fase: 'rimanda', richiesta_id }                                                → { ok }
//
// verify_jwt false DI PROPOSITO: la chiamano visitatori senza accesso. I controlli sono qui:
//   · la scheda deve essere nell'elenco pubblico (scheda_per_contatto, solo service_role);
//   · «sito_web» è la trappola per i programmi automatici: piena = finta riuscita, niente salvato;
//   · limiti per connessione (IP, salvato solo come impronta), per email e per telefono;
//   · codice valido 15 minuti, 5 tentativi, al massimo 4 codici, uno al minuto.
// Le mail partono da send-mail (Postmark): «contatto-codice» al cliente, «contatto-nuova-richiesta»
// al professionista, con la risposta che va dritta al cliente (replyTo).
// Gli errori dicono cosa fare, mai il nome di un fornitore.

import { createClient } from "https://esm.sh/@supabase/supabase-js@2.39.3";

const supabase = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
const APP_URL = (Deno.env.get("APP_URL") ?? "https://www.lexum.it").replace(/\/+$/, "");

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

const MINUTI_VALIDITA = 15;
const TENTATIVI_MASSIMI = 5;
const CODICI_MASSIMI = 4;
const SECONDI_FRA_CODICI = 60;

const GENERICO = "Il messaggio non è partito. Riprova tra poco.";

function risposta(corpo: Record<string, unknown>, stato = 200): Response {
  return new Response(JSON.stringify(corpo), { status: stato, headers: { ...CORS, "Content-Type": "application/json" } });
}

async function impronta(testo: string): Promise<string> {
  const h = new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(testo)));
  return Array.from(h).map((b) => b.toString(16).padStart(2, "0")).join("");
}

function codiceNuovo(): string {
  const n = new Uint32Array(1);
  crypto.getRandomValues(n);
  return String(n[0] % 1_000_000).padStart(6, "0");
}

function ipDi(req: Request): string {
  const inoltrato = req.headers.get("x-forwarded-for") ?? "";
  return (inoltrato.split(",")[0] || req.headers.get("cf-connecting-ip") || req.headers.get("x-real-ip") || "").trim();
}

const testo = (v: unknown, max: number) => (typeof v === "string" ? v.trim() : "").slice(0, max + 1);
const emailValida = (e: string) => /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(e) && e.length <= 160;

async function inviaEmail(to: string, templateAlias: string, templateModel: Record<string, unknown>, replyTo?: string) {
  const res = await fetch(`${Deno.env.get("SUPABASE_URL")}/functions/v1/send-mail`, {
    method: "POST",
    headers: { "Content-Type": "application/json", "Authorization": `Bearer ${Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")}` },
    body: JSON.stringify({
      to, templateAlias, templateModel,
      tipo: templateAlias.replace(/-/g, "_"),
      origine: "contatta-professionista",
      ...(replyTo ? { replyTo } : {}),
    }),
  });
  if (!res.ok) throw new Error(`send-mail ${res.status}: ${(await res.text()).slice(0, 200)}`);
}

// Quante richieste da questa impronta/email/telefono da un certo momento
async function conta(colonna: string, valore: string, dopo: Date, professionista?: string): Promise<number> {
  let q = supabase.from("contatti_professionisti").select("id", { count: "exact", head: true })
    .eq(colonna, valore).gte("creato_il", dopo.toISOString());
  if (professionista) q = q.eq("professionista_id", professionista);
  const { count, error } = await q;
  if (error) throw new Error(`conteggio ${colonna}: ${error.message}`);
  return count ?? 0;
}

async function mandaCodice(id: string, email: string, nome: string, professionista: string) {
  const codice = codiceNuovo();
  return { codice, hash: await impronta(`${id}:${codice}`), invio: () => inviaEmail(email, "contatto-codice", {
    nome, codice, professionista, minuti: MINUTI_VALIDITA, app_url: APP_URL,
  }) };
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  if (req.method !== "POST") return risposta({ ok: false, error: "Metodo non ammesso." }, 405);

  try {
    const corpo = await req.json().catch(() => ({}));
    const fase = corpo?.fase;
    const adesso = new Date();

    // ── 1. La richiesta: si salva da confermare e parte il codice ───────────────────────────────────
    if (fase === "richiesta") {
      // la trappola: un programma che riempie tutto riceve un «ok» e non succede niente
      if (testo(corpo.sito_web, 200)) return risposta({ ok: true, richiesta_id: crypto.randomUUID() });

      const nome = testo(corpo.nome, 60), cognome = testo(corpo.cognome, 60);
      const email = testo(corpo.email, 160).toLowerCase();
      const telefono = testo(corpo.telefono, 20).replace(/[\s.()/-]/g, "");
      const messaggio = testo(corpo.messaggio, 2000);
      const slug = testo(corpo.slug, 120);
      if (!nome || !cognome || !email || !telefono || !messaggio || !slug) {
        return risposta({ ok: false, error: "Compila nome, cognome, email, telefono e messaggio." }, 400);
      }
      if (nome.length > 60 || cognome.length > 60 || messaggio.length > 2000) {
        return risposta({ ok: false, error: "Il testo è troppo lungo." }, 400);
      }
      if (!emailValida(email)) return risposta({ ok: false, error: "L'email non sembra giusta." }, 400);
      if (!/^\+[1-9]\d{6,14}$/.test(telefono)) return risposta({ ok: false, error: "Il numero di telefono non sembra giusto." }, 400);

      const { data: schede, error: errScheda } = await supabase.rpc("scheda_per_contatto", { p_slug: slug });
      if (errScheda) throw new Error(`scheda_per_contatto: ${errScheda.message}`);
      const scheda = Array.isArray(schede) ? schede[0] : schede;
      if (!scheda?.user_id) return risposta({ ok: false, error: "Questo professionista non è più nell'elenco." }, 404);

      // i limiti: chi scrive tanto, o di continuo, si ferma qui
      const ip = ipDi(req);
      const ipHash = ip ? await impronta(`lexum-contatti:${ip}`) : null;
      const unOra = new Date(adesso.getTime() - 3600e3), unGiorno = new Date(adesso.getTime() - 86400e3);
      if (ipHash && (await conta("ip_hash", ipHash, unOra) >= 5 || await conta("ip_hash", ipHash, unGiorno) >= 20)) {
        return risposta({ ok: false, error: "Troppe richieste da questa connessione: riprova più tardi." }, 429);
      }
      if (await conta("email", email, unGiorno, scheda.user_id) >= 3) {
        return risposta({ ok: false, error: "Hai già scritto a questo professionista: aspetta la sua risposta." }, 429);
      }
      if (await conta("email", email, unGiorno) >= 8 || await conta("telefono", telefono, unGiorno) >= 8) {
        return risposta({ ok: false, error: "Troppe richieste oggi: riprova domani." }, 429);
      }

      const id = crypto.randomUUID();
      const { hash, invio } = await mandaCodice(id, email, nome, scheda.nome_completo);
      const { error: errIns } = await supabase.from("contatti_professionisti").insert({
        id, professionista_id: scheda.user_id, nome, cognome, email, telefono, messaggio,
        stato: "da_confermare", codice_hash: hash,
        codice_scade_il: new Date(adesso.getTime() + MINUTI_VALIDITA * 60e3).toISOString(),
        ip_hash: ipHash,
      });
      if (errIns) throw new Error(`insert: ${errIns.message}`);
      await invio();
      return risposta({ ok: true, richiesta_id: id });
    }

    // Le fasi dopo: la richiesta da confermare
    const richiestaId = testo(corpo.richiesta_id, 40);
    if (!/^[0-9a-f-]{36}$/i.test(richiestaId)) return risposta({ ok: false, error: "Richiesta scaduta: riscrivi il messaggio." }, 404);
    const { data: r, error: errR } = await supabase.from("contatti_professionisti").select("*").eq("id", richiestaId).maybeSingle();
    if (errR) throw new Error(`lettura: ${errR.message}`);
    if (!r) return risposta({ ok: false, error: "Richiesta scaduta: riscrivi il messaggio." }, 404);

    // ── 2. La conferma: codice giusto → la richiesta arriva al professionista ──────────────────────
    if (fase === "conferma") {
      if (r.stato === "confermata") return risposta({ ok: true });
      if (r.tentativi >= TENTATIVI_MASSIMI) {
        return risposta({ ok: false, error: "Troppi tentativi: chiedi un codice nuovo." }, 429);
      }
      if (!r.codice_scade_il || new Date(r.codice_scade_il) < adesso) {
        return risposta({ ok: false, error: "Il codice è scaduto: chiedine uno nuovo." }, 410);
      }
      const codice = testo(corpo.codice, 6);
      if (!/^\d{6}$/.test(codice) || await impronta(`${r.id}:${codice}`) !== r.codice_hash) {
        await supabase.from("contatti_professionisti").update({ tentativi: r.tentativi + 1 }).eq("id", r.id);
        return risposta({ ok: false, error: "Il codice non è giusto. Controlla l'email e riprova." }, 400);
      }
      const { error: errConf } = await supabase.from("contatti_professionisti").update({
        stato: "confermata", confermato_il: adesso.toISOString(), codice_hash: null, codice_scade_il: null,
      }).eq("id", r.id).eq("stato", "da_confermare");
      if (errConf) throw new Error(`conferma: ${errConf.message}`);

      // al professionista, anche se nel frattempo la scheda fosse uscita dall'elenco: il cliente ha scritto quando c'era
      const [{ data: prof }, { data: scheda }] = await Promise.all([
        supabase.from("profiles").select("email, role").eq("id", r.professionista_id).maybeSingle(),
        supabase.from("schede_professionisti").select("titolo, nome, cognome").eq("user_id", r.professionista_id).maybeSingle(),
      ]);
      if (prof?.email) {
        const richieste = `${APP_URL}${prof.role === "user" ? "/area/scheda-pubblica#richieste" : "/assistenza?tab=scheda"}`;
        await inviaEmail(prof.email, "contatto-nuova-richiesta", {
          professionista: [scheda?.titolo, scheda?.nome, scheda?.cognome].filter(Boolean).join(" "),
          cliente: { nome: r.nome, cognome: r.cognome, email: r.email, telefono: r.telefono, messaggio: r.messaggio },
          richieste_url: richieste, app_url: APP_URL,
        }, r.email);
      }
      return risposta({ ok: true });
    }

    // ── 3. Un codice nuovo (al massimo uno al minuto, quattro in tutto) ────────────────────────────
    if (fase === "rimanda") {
      if (r.stato === "confermata") return risposta({ ok: true });
      if (adesso.getTime() - new Date(r.ultimo_codice_il).getTime() < SECONDI_FRA_CODICI * 1000) {
        return risposta({ ok: false, error: "Aspetta un minuto prima di chiedere un altro codice." }, 429);
      }
      if (r.codici_mandati >= CODICI_MASSIMI) {
        return risposta({ ok: false, error: "Troppi codici: riscrivi la richiesta più tardi." }, 429);
      }
      const { data: scheda } = await supabase.from("schede_professionisti").select("titolo, nome, cognome").eq("user_id", r.professionista_id).maybeSingle();
      const { hash, invio } = await mandaCodice(r.id, r.email, r.nome, [scheda?.titolo, scheda?.nome, scheda?.cognome].filter(Boolean).join(" "));
      const { error: errUp } = await supabase.from("contatti_professionisti").update({
        codice_hash: hash, codice_scade_il: new Date(adesso.getTime() + MINUTI_VALIDITA * 60e3).toISOString(),
        tentativi: 0, codici_mandati: r.codici_mandati + 1, ultimo_codice_il: adesso.toISOString(),
      }).eq("id", r.id);
      if (errUp) throw new Error(`rimanda: ${errUp.message}`);
      await invio();
      return risposta({ ok: true });
    }

    return risposta({ ok: false, error: "Richiesta non valida." }, 400);
  } catch (e) {
    console.error("contatta-professionista:", e instanceof Error ? e.message : e);
    return risposta({ ok: false, error: GENERICO }, 500);
  }
});
