-- 05-12-2026: nella prova gratuita al massimo 3 clienti (prima nessun limite: 0 = «senza limite» in create-cliente).
-- attiva_prova_gratuita copia limite_clienti del prodotto in limite_clienti_piano: basta il prodotto, più chi è in prova adesso.
-- Applicata sul DB IT via MCP il 05-12-2026.
update public.prodotti set limite_clienti = 3 where tipo = 'gratuito';
update public.profiles p set limite_clienti_piano = 3
 where p.piano_id in (select id from public.prodotti where tipo = 'gratuito')
   and coalesce(p.limite_clienti_piano, 0) = 0;
