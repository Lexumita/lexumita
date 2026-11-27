-- 27-11-2026 · «Trova il tuo professionista»
--
-- La scheda pubblica di avvocati e commercialisti (decisioni del 23-27/11):
--   · compare solo chi ha i documenti verificati, la scheda completa, l'abbonamento della scheda
--     valido (10 €/mese o 99 €/anno, rinnovo automatico con Tagadapay) e «Visibile a tutti» acceso;
--   · basta la scheda: non serve un piano Lexum (va bene anche il ruolo user con la professione dichiarata);
--   · il modulo «Scrivi» è libero ma vuole nome, cognome, email, telefono e un codice mandato all'email:
--     le richieste da confermare le salva la funzione contatta-professionista (service_role).
-- Il sito chiede: scheda_stato(), trova_professionisti(), scheda_professionista_pubblica(slug),
-- la tabella schede_professionisti (la propria) e contatti_professionisti (le proprie, confermate).

-- ── 1. Il pacchetto: tipo di prodotto e genere di abbonamento nuovi ─────────────────────────────
alter table public.prodotti drop constraint prodotti_tipo_check;
alter table public.prodotti add constraint prodotti_tipo_check check (tipo = any (array[
  'abbonamento', 'seat_addon', 'accesso_singolo', 'crediti_ai', 'spazio_archiviazione', 'gratuito',
  'clienti_addon', 'piano_privato', 'scheda_professionista']));

alter table public.abbonamenti drop constraint abbonamenti_genere_check;
alter table public.abbonamenti add constraint abbonamenti_genere_check check (genere = any (array['piano', 'archivio', 'scheda']));

-- Il webhook registra ogni pagamento col tipo del prodotto: senza questa riga il pagamento della scheda
-- non entrerebbe in transazioni (e l'errore resterebbe muto)
alter table public.transazioni drop constraint transazioni_tipo_check;
alter table public.transazioni add constraint transazioni_tipo_check check (tipo = any (array[
  'abbonamento', 'seat_addon', 'clienti_addon', 'accesso_singolo', 'crediti_ai', 'spazio_archiviazione',
  'gratuito', 'piano_privato', 'scheda_professionista']));

-- I due prodotti nascono SPENTI: si accendono con la pubblicazione del sito
insert into public.prodotti (nome, tipo, prezzo, durata_mesi, attivo, target_role, codice, rinnovo_automatico, posti, crediti_ai_mensili, spazio_gb)
values
  ('Scheda in Trova il tuo professionista — Mensile', 'scheda_professionista', 10.00, 1, false, 'entrambi', 'scheda_mese', true, 0, 0, 0),
  ('Scheda in Trova il tuo professionista — Annuale', 'scheda_professionista', 99.00, 12, false, 'entrambi', 'scheda_anno', true, 0, 0, 0)
on conflict do nothing;

-- ── 2. Le schede ─────────────────────────────────────────────────────────────────────────────
create table public.schede_professionisti (
  user_id uuid primary key references public.profiles(id) on delete cascade,
  professione text not null check (professione in ('avvocato', 'commercialista')),
  slug text unique,
  titolo text not null default '' check (char_length(titolo) <= 20),
  nome text not null default '' check (char_length(nome) <= 60),
  cognome text not null default '' check (char_length(cognome) <= 60),
  studio text not null default '' check (char_length(studio) <= 120),
  ordine text not null default '' check (char_length(ordine) <= 120),
  anno_iscrizione integer check (anno_iscrizione between 1940 and 2100),
  aree text[] not null default '{}' check (cardinality(aree) <= 6),
  presentazione text not null default '' check (char_length(presentazione) <= 800),
  lingue text[] not null default '{}' check (cardinality(lingue) <= 15),
  indirizzo text not null default '' check (char_length(indirizzo) <= 120),
  civico text not null default '' check (char_length(civico) <= 12),
  cap text not null default '' check (char_length(cap) <= 10),
  comune text not null default '' check (char_length(comune) <= 80),
  provincia text not null default '' check (char_length(provincia) <= 3),
  lat double precision check (lat between -90 and 90),
  lng double precision check (lng between -180 and 180),
  online boolean not null default false,
  telefono text not null default '' check (char_length(telefono) <= 40),
  email text not null default '' check (char_length(email) <= 160),
  sito text not null default '' check (char_length(sito) <= 200),
  foto_path text check (foto_path is null or foto_path like (user_id::text || '/%')),
  visibile boolean not null default false,
  visibile_dal timestamptz,
  prima_pubblicazione timestamptz,
  nascosta_admin boolean not null default false,
  nota_admin text,
  creata_il timestamptz not null default now(),
  aggiornata_il timestamptz not null default now()
);

comment on table public.schede_professionisti is
  'Trova il tuo professionista (27-11-2026): la scheda pubblica. Si legge in pubblico solo da trova_professionisti / scheda_professionista_pubblica.';

-- Cosa manca perché una scheda sia completa (le stesse regole del sito, src/lib/schedaProfessionista.js)
create or replace function public.scheda_mancanti(s public.schede_professionisti)
returns text[] language sql immutable set search_path to 'public', 'pg_temp' as $$
  select array_remove(array[
    case when btrim(s.nome) = '' or btrim(s.cognome) = '' then 'nome e cognome' end,
    case when btrim(s.ordine) = '' then 'ordine di appartenenza' end,
    case when cardinality(s.aree) = 0 then 'almeno un''area di attività' end,
    case when btrim(s.indirizzo) = '' or btrim(s.comune) = '' or btrim(s.provincia) = '' then 'indirizzo dello studio' end,
    case when s.lat is null or s.lng is null then 'posizione sulla mappa' end
  ], null)
$$;

-- L'abbonamento della scheda pagato e non finito (anche se disdetto: vale fino alla fine del periodo)
create or replace function public.scheda_abbonamento_valido(p_user uuid)
returns boolean language sql stable security definer set search_path to 'public', 'pg_temp' as $$
  select exists (select 1 from public.abbonamenti a
                  where a.user_id = p_user and a.genere = 'scheda' and a.stato <> 'chiuso' and a.periodo_fine > now())
$$;

-- La professione: il ruolo se è già professionista, altrimenti quella dichiarata alla verifica
create or replace function public.scheda_professione_di(p_user uuid)
returns text language sql stable security definer set search_path to 'public', 'pg_temp' as $$
  select case when role in ('avvocato', 'commercialista') then role
              when tipo_richiesta in ('avvocato', 'commercialista') then tipo_richiesta end
    from public.profiles where id = p_user
$$;

-- L'indirizzo della scheda: «mario-rossi-milano»
create or replace function public.scheda_slug_base(p_testo text)
returns text language sql immutable set search_path to 'public', 'pg_temp' as $$
  select coalesce(nullif(btrim(regexp_replace(
           translate(lower(coalesce(p_testo, '')), 'àáâãäåèéêëìíîïòóôõöùúûüñç', 'aaaaaaeeeeiiiiooooouuuunc'),
           '[^a-z0-9]+', '-', 'g'), '-'), ''), 'scheda')
$$;

-- Nell'elenco pubblico: le stesse condizioni per la lista, per la scheda singola e per i contatti
create or replace function public.scheda_in_elenco(s public.schede_professionisti, p_verifica text, p_disattivato timestamptz)
returns boolean language sql stable security definer set search_path to 'public', 'pg_temp' as $$
  select s.visibile and not s.nascosta_admin and p_verifica = 'approved' and p_disattivato is null
     and cardinality(public.scheda_mancanti(s)) = 0 and public.scheda_abbonamento_valido(s.user_id)
$$;

-- I controlli a ogni scrittura
create or replace function public.schede_professionisti_controlli()
returns trigger language plpgsql security definer set search_path to 'public', 'pg_temp' as $$
declare
  utente uuid := auth.uid();
  amministratore boolean := coalesce(public.is_admin(), false);
  base text;
  candidato text;
  n integer := 1;
  mancanti text[];
  verifica text;
begin
  -- dal sito: solo la propria scheda, e i campi dell'admin non si toccano
  if utente is not null and not amministratore then
    if tg_op = 'INSERT' then
      new.nascosta_admin := false;
      new.nota_admin := null;
      new.prima_pubblicazione := null;
      new.visibile_dal := null;
      new.creata_il := now();
    else
      if new.user_id <> old.user_id then
        raise exception 'Campo non modificabile: user_id' using errcode = '42501';
      end if;
      new.nascosta_admin := old.nascosta_admin;
      new.nota_admin := old.nota_admin;
      new.prima_pubblicazione := old.prima_pubblicazione;
      new.visibile_dal := old.visibile_dal;
      new.creata_il := old.creata_il;
      new.slug := old.slug;
    end if;
  end if;

  new.professione := coalesce(public.scheda_professione_di(new.user_id), new.professione);
  if new.professione is null then
    raise exception 'PROFESSIONE_MANCANTE' using errcode = 'P0001', detail = 'indica la professione nella verifica del profilo';
  end if;
  new.provincia := upper(btrim(new.provincia));
  new.aggiornata_il := now();

  -- l'indirizzo si sceglie finché la scheda non è mai stata pubblicata, poi resta (i collegamenti non si rompono)
  if new.slug is null or new.prima_pubblicazione is null then
    base := left(public.scheda_slug_base(concat_ws(' ', new.nome, new.cognome, new.comune)), 70);
    candidato := base;
    while exists (select 1 from public.schede_professionisti x where x.slug = candidato and x.user_id <> new.user_id) loop
      n := n + 1;
      candidato := base || '-' || n;
    end loop;
    new.slug := candidato;
  end if;

  -- «Visibile a tutti» si accende solo con i requisiti; si spegne sempre
  if new.visibile and (tg_op = 'INSERT' or not old.visibile) then
    select verification_status into verifica from public.profiles where id = new.user_id;
    mancanti := public.scheda_mancanti(new);
    if coalesce(verifica, 'none') <> 'approved' then mancanti := array_prepend('documenti verificati', mancanti); end if;
    if not public.scheda_abbonamento_valido(new.user_id) then mancanti := array_append(mancanti, 'abbonamento attivo'); end if;
    if new.nascosta_admin then mancanti := array_append(mancanti, 'scheda sospesa'); end if;
    if cardinality(mancanti) > 0 then
      raise exception 'SCHEDA_NON_PUBBLICABILE' using errcode = 'P0001', detail = array_to_string(mancanti, ', ');
    end if;
    new.visibile_dal := now();
    new.prima_pubblicazione := coalesce(new.prima_pubblicazione, now());
  elsif not new.visibile then
    new.visibile_dal := null;
  end if;
  return new;
end $$;

create trigger trg_schede_professionisti_controlli
  before insert or update on public.schede_professionisti
  for each row execute function public.schede_professionisti_controlli();

alter table public.schede_professionisti enable row level security;
create policy schede_select_propria on public.schede_professionisti for select to authenticated
  using (user_id = (select auth.uid()) or public.is_admin());
create policy schede_insert_propria on public.schede_professionisti for insert to authenticated
  with check (user_id = (select auth.uid()));
create policy schede_update_propria on public.schede_professionisti for update to authenticated
  using (user_id = (select auth.uid()) or public.is_admin())
  with check (user_id = (select auth.uid()) or public.is_admin());
create policy schede_delete_propria on public.schede_professionisti for delete to authenticated
  using (user_id = (select auth.uid()));

-- Le tabelle nuove nascono con tutti i permessi ad anon e authenticated (vedi lexum-it-sql-e-rls): si rifanno
revoke all on public.schede_professionisti from anon, authenticated;
grant select, insert, update, delete on public.schede_professionisti to authenticated;

-- ── 3. Lo stato della propria scheda (la pagina del professionista) ──────────────────────────────
create or replace function public.scheda_stato()
returns jsonb language plpgsql stable security definer set search_path to 'public', 'pg_temp' as $$
declare
  u uuid := auth.uid();
  verifica text;
  s public.schede_professionisti;
  mancanti text[];
  valido boolean;
  ab jsonb;
begin
  if u is null then raise exception 'Accesso richiesto' using errcode = '42501'; end if;
  select coalesce(verification_status, 'none') into verifica from public.profiles where id = u;
  select * into s from public.schede_professionisti where user_id = u;
  mancanti := case when s.user_id is null then array['la scheda'] else public.scheda_mancanti(s) end;
  valido := public.scheda_abbonamento_valido(u);
  -- l'ultimo abbonamento della scheda pagato (anche finito: le richieste già arrivate restano visibili)
  select jsonb_build_object('id', a.id, 'prodotto_id', a.prodotto_id, 'codice', pr.codice, 'nome', pr.nome,
                            'prezzo', pr.prezzo, 'stato', a.stato, 'periodo_fine', a.periodo_fine, 'fornitore', a.fornitore)
    into ab
    from public.abbonamenti a join public.prodotti pr on pr.id = a.prodotto_id
   where a.user_id = u and a.genere = 'scheda' and a.periodo_fine is not null
   order by a.periodo_fine desc
   limit 1;
  return jsonb_build_object(
    'professione', public.scheda_professione_di(u),
    'verifica', verifica,
    'verificato', verifica = 'approved',
    'completa', s.user_id is not null and cardinality(mancanti) = 0,
    'mancanti', to_jsonb(mancanti),
    'abbonamento', ab,
    'abbonamento_valido', valido,
    'visibile', coalesce(s.visibile, false),
    'nascosta_admin', coalesce(s.nascosta_admin, false),
    'pubblica', coalesce(s.visibile, false) and not coalesce(s.nascosta_admin, false)
                and verifica = 'approved' and cardinality(mancanti) = 0 and valido
  );
end $$;

-- ── 4. L'elenco pubblico e la scheda singola (anche senza accesso) ───────────────────────────────
create or replace function public.trova_professionisti()
returns table (slug text, professione text, titolo text, nome text, cognome text, studio text, ordine text,
               anno_iscrizione integer, aree text[], presentazione text, lingue text[], indirizzo text, civico text,
               cap text, comune text, provincia text, lat double precision, lng double precision, online boolean,
               telefono text, email text, sito text, foto_path text)
language sql stable security definer set search_path to 'public', 'pg_temp' as $$
  select s.slug, s.professione, s.titolo, s.nome, s.cognome, s.studio, s.ordine, s.anno_iscrizione, s.aree,
         s.presentazione, s.lingue, s.indirizzo, s.civico, s.cap, s.comune, s.provincia, s.lat, s.lng, s.online,
         s.telefono, s.email, s.sito, s.foto_path
    from public.schede_professionisti s
    join public.profiles p on p.id = s.user_id
   where public.scheda_in_elenco(s, p.verification_status, p.disattivato_at)
   -- l'ordine cambia ogni giorno ed è uguale per tutti: nessuno paga per stare in cima
   order by md5(s.user_id::text || current_date::text)
   limit 500
$$;

create or replace function public.scheda_professionista_pubblica(p_slug text)
returns table (slug text, professione text, titolo text, nome text, cognome text, studio text, ordine text,
               anno_iscrizione integer, aree text[], presentazione text, lingue text[], indirizzo text, civico text,
               cap text, comune text, provincia text, lat double precision, lng double precision, online boolean,
               telefono text, email text, sito text, foto_path text)
language sql stable security definer set search_path to 'public', 'pg_temp' as $$
  select s.slug, s.professione, s.titolo, s.nome, s.cognome, s.studio, s.ordine, s.anno_iscrizione, s.aree,
         s.presentazione, s.lingue, s.indirizzo, s.civico, s.cap, s.comune, s.provincia, s.lat, s.lng, s.online,
         s.telefono, s.email, s.sito, s.foto_path
    from public.schede_professionisti s
    join public.profiles p on p.id = s.user_id
   where s.slug = p_slug and public.scheda_in_elenco(s, p.verification_status, p.disattivato_at)
$$;

-- Per contatta-professionista (solo service_role): a chi va la richiesta
create or replace function public.scheda_per_contatto(p_slug text)
returns table (user_id uuid, email text, nome_completo text, role text)
language sql stable security definer set search_path to 'public', 'pg_temp' as $$
  select s.user_id, p.email, btrim(concat_ws(' ', nullif(s.titolo, ''), s.nome, s.cognome)), p.role
    from public.schede_professionisti s
    join public.profiles p on p.id = s.user_id
   where s.slug = p_slug and public.scheda_in_elenco(s, p.verification_status, p.disattivato_at)
$$;

-- ── 5. Le richieste di contatto ──────────────────────────────────────────────────────────────────
create table public.contatti_professionisti (
  id uuid primary key default gen_random_uuid(),
  professionista_id uuid not null references public.profiles(id) on delete cascade,
  nome text not null check (char_length(btrim(nome)) between 1 and 60),
  cognome text not null check (char_length(btrim(cognome)) between 1 and 60),
  email text not null check (char_length(email) between 5 and 160),
  telefono text not null check (telefono ~ '^\+[1-9][0-9]{6,14}$'),
  messaggio text not null check (char_length(btrim(messaggio)) between 1 and 2000),
  stato text not null default 'da_confermare' check (stato in ('da_confermare', 'confermata')),
  codice_hash text,
  codice_scade_il timestamptz,
  tentativi integer not null default 0,
  codici_mandati integer not null default 1,
  ultimo_codice_il timestamptz not null default now(),
  ip_hash text,
  creato_il timestamptz not null default now(),
  confermato_il timestamptz,
  letto_il timestamptz
);
comment on table public.contatti_professionisti is
  'Richieste di contatto dal modulo «Scrivi» (27-11-2026). Le scrive solo contatta-professionista; il professionista vede le sue confermate.';
create index contatti_professionisti_professionista on public.contatti_professionisti (professionista_id, creato_il desc);
-- l'email si salva già in minuscolo (contatta-professionista)
create index contatti_professionisti_email on public.contatti_professionisti (email, creato_il desc);
create index contatti_professionisti_telefono on public.contatti_professionisti (telefono, creato_il desc);
create index contatti_professionisti_ip on public.contatti_professionisti (ip_hash, creato_il desc);

alter table public.contatti_professionisti enable row level security;
create policy contatti_select_proprie on public.contatti_professionisti for select to authenticated
  using ((professionista_id = (select auth.uid()) and stato = 'confermata') or public.is_admin());
create policy contatti_update_lette on public.contatti_professionisti for update to authenticated
  using (professionista_id = (select auth.uid()) and stato = 'confermata')
  with check (professionista_id = (select auth.uid()) and stato = 'confermata');
revoke all on public.contatti_professionisti from anon, authenticated;
-- niente codice, IP o tentativi al browser; dal browser si segna solo «letta»
grant select (id, nome, cognome, email, telefono, messaggio, stato, creato_il, confermato_il, letto_il)
  on public.contatti_professionisti to authenticated;
grant update (letto_il) on public.contatti_professionisti to authenticated;

-- Le richieste mai confermate non si tengono: via dopo due giorni
select cron.schedule('pulisci-contatti-non-confermati', '41 3 * * *',
  $$delete from public.contatti_professionisti where stato = 'da_confermare' and creato_il < now() - interval '2 days'$$);

-- ── 6. Le foto delle schede ──────────────────────────────────────────────────────────────────────
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('schede-professionisti', 'schede-professionisti', true, 2097152, array['image/webp', 'image/jpeg', 'image/png'])
on conflict (id) do nothing;

create policy schede_foto_leggi_propria on storage.objects for select to authenticated
  using (bucket_id = 'schede-professionisti' and (storage.foldername(name))[1] = (select auth.uid())::text);
create policy schede_foto_carica_propria on storage.objects for insert to authenticated
  with check (bucket_id = 'schede-professionisti' and (storage.foldername(name))[1] = (select auth.uid())::text);
create policy schede_foto_cambia_propria on storage.objects for update to authenticated
  using (bucket_id = 'schede-professionisti' and (storage.foldername(name))[1] = (select auth.uid())::text)
  with check (bucket_id = 'schede-professionisti' and (storage.foldername(name))[1] = (select auth.uid())::text);
create policy schede_foto_togli_propria on storage.objects for delete to authenticated
  using (bucket_id = 'schede-professionisti' and (storage.foldername(name))[1] = (select auth.uid())::text);

-- ── 7. Gli abbonamenti della scheda: un periodo pagato non tocca l'archivio ──────────────────────
create or replace function public.abbonamento_periodo(p_abbonamento uuid, p_chiave text, p_fine timestamp with time zone DEFAULT NULL::timestamp with time zone, p_importo numeric DEFAULT NULL::numeric, p_valuta text DEFAULT NULL::text, p_prodotto uuid DEFAULT NULL::uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare
  a public.abbonamenti;
  pr public.prodotti;
  prof record;
  v_mesi numeric;
  v_base timestamptz;
  v_fine timestamptz;
begin
  if coalesce(p_chiave, '') = '' then raise exception 'pagamento senza chiave'; end if;
  select * into a from public.abbonamenti where id = p_abbonamento for update;
  if not found then raise exception 'abbonamento non trovato'; end if;
  if exists (select 1 from public.abbonamenti_periodi where chiave = p_chiave) then
    return jsonb_build_object('esito', 'gia', 'periodo_fine', a.periodo_fine);
  end if;
  if p_prodotto is not null and p_prodotto <> a.prodotto_id then
    update public.abbonamenti set prodotto_id = p_prodotto where id = a.id;
    a.prodotto_id := p_prodotto;
  end if;
  select * into pr from public.prodotti where id = a.prodotto_id;
  select id, role, studio_id, abbonamento_scadenza into prof from public.profiles where id = a.user_id for update;

  if p_fine is not null then
    v_fine := p_fine;
  else
    v_mesi := coalesce(pr.durata_mesi, 1);
    v_base := greatest(now(), coalesce(a.periodo_fine, now()));
    v_fine := v_base + make_interval(months => floor(v_mesi)::int)
                     + make_interval(days => round((v_mesi - floor(v_mesi)) * 30)::int);
  end if;

  if a.genere = 'piano' then
    if prof.role = 'user' then
      update public.profiles set
        piano_id = pr.id,
        abbonamento_tipo = to_jsonb(pr.nome) #>> '{}',
        abbonamento_scadenza = greatest(v_fine, case when abbonamento_scadenza > now() and piano_id = pr.id
                                                     then abbonamento_scadenza end),
        abbonamento_stato = 'attivo',
        grazia_fino_al = null,
        spazio_gb_piano = coalesce(pr.spazio_gb, 0)
      where id = a.user_id;
    end if;
    if coalesce(pr.crediti_ai_mensili, 0) > 0 then
      insert into public.crediti_ai (user_id, studio_id, tipo, crediti_totali, crediti_usati, periodo_inizio, periodo_fine)
      values (a.user_id, prof.studio_id, 'piano', pr.crediti_ai_mensili, 0, now(), v_fine);
    end if;
    insert into public.piani_privati_attivazioni (stripe_session_id, user_id, prodotto_id, scadenza, crediti, esito)
    values (p_chiave, a.user_id, pr.id, v_fine, coalesce(pr.crediti_ai_mensili, 0),
            case when prof.role = 'user' then 'attivato' else 'solo_crediti' end)
    on conflict do nothing;
  elsif a.genere = 'archivio' then
    insert into public.spazio_archiviazione (proprietario_id, gb, prodotto_id, periodo_inizio, periodo_fine, rinnovo_automatico, abbonamento_id)
    values (a.user_id, coalesce(pr.spazio_gb, 0), pr.id, now(), v_fine, true, a.id)
    on conflict (abbonamento_id) where abbonamento_id is not null
    do update set periodo_fine = excluded.periodo_fine, gb = excluded.gb, prodotto_id = excluded.prodotto_id;
  end if;
  -- 27-11-2026: genere 'scheda' (Trova il tuo professionista): conta solo il periodo, qui sotto

  update public.abbonamenti set
    periodo_fine = v_fine,
    stato = case when stato in ('disdetto', 'chiuso') then stato else 'attivo' end,
    aggiornato_il = now()
  where id = a.id;
  insert into public.abbonamenti_periodi (abbonamento_id, chiave, periodo_fine, importo, valuta)
  values (a.id, p_chiave, v_fine, p_importo, p_valuta);

  return jsonb_build_object('esito', 'ok', 'periodo_fine', v_fine, 'genere', a.genere,
    'crediti', coalesce(pr.crediti_ai_mensili, 0), 'gb', coalesce(pr.spazio_gb, 0));
end $function$;

create or replace function public.abbonamento_chiudi(p_abbonamento uuid, p_subito boolean DEFAULT false)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare a public.abbonamenti;
begin
  select * into a from public.abbonamenti where id = p_abbonamento for update;
  if not found then return; end if;
  update public.abbonamenti set stato = 'chiuso', aggiornato_il = now(),
    periodo_fine = case when p_subito then least(coalesce(periodo_fine, now()), now()) else periodo_fine end
  where id = a.id;
  if not p_subito then return; end if;
  if a.genere = 'piano' then
    update public.profiles set abbonamento_scadenza = now()
     where id = a.user_id and piano_id = a.prodotto_id and abbonamento_scadenza > now()
       and not exists (select 1 from public.abbonamenti b where b.user_id = a.user_id and b.id <> a.id
                         and b.genere = 'piano' and b.stato <> 'chiuso' and b.periodo_fine > now());
    update public.crediti_ai set crediti_totali = crediti_usati
     where user_id = a.user_id and tipo = 'piano' and periodo_fine > now();
  elsif a.genere = 'archivio' then
    update public.spazio_archiviazione set periodo_fine = now() where abbonamento_id = a.id and periodo_fine > now();
  end if;
  -- genere 'scheda': periodo_fine a adesso basta, la scheda esce dall'elenco da sola
end $function$;

-- ── 8. Chi può chiamare cosa ─────────────────────────────────────────────────────────────────────
-- Le funzioni nuove nascono eseguibili da anon (permessi predefiniti dello schema): si chiudono tutte, poi si apre il giusto
revoke all on function public.scheda_mancanti(public.schede_professionisti) from public, anon, authenticated;
revoke all on function public.scheda_abbonamento_valido(uuid) from public, anon, authenticated;
revoke all on function public.scheda_professione_di(uuid) from public, anon, authenticated;
revoke all on function public.scheda_slug_base(text) from public, anon, authenticated;
revoke all on function public.scheda_in_elenco(public.schede_professionisti, text, timestamptz) from public, anon, authenticated;
revoke all on function public.schede_professionisti_controlli() from public, anon, authenticated;
revoke all on function public.scheda_stato() from public, anon, authenticated;
revoke all on function public.trova_professionisti() from public, anon, authenticated;
revoke all on function public.scheda_professionista_pubblica(text) from public, anon, authenticated;
revoke all on function public.scheda_per_contatto(text) from public, anon, authenticated;

grant execute on function public.scheda_stato() to authenticated;
grant execute on function public.trova_professionisti() to anon, authenticated;
grant execute on function public.scheda_professionista_pubblica(text) to anon, authenticated;
grant execute on function public.scheda_per_contatto(text) to service_role;
