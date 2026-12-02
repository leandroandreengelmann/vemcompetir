-- ============================================================================
-- MÓDULO DE SEMINÁRIOS — tabelas novas (somente ADITIVO)
--
-- STATUS: APLICADO em produção em 2026-12-02 (migration "seminarios_modulo_tabelas"),
-- com autorização do dono. Nenhuma tabela existente foi alterada.
--
-- Fluxo: seminarios -> seminario_ingressos (preço/vagas por sexo)
--        -> seminario_inscricoes -> seminario_pagamentos (Asaas)
-- Escrita acontece SOMENTE pelo servidor (service_role). O público lê apenas
-- seminários publicados; o atleta lê apenas as próprias inscrições/pagamentos.
-- ============================================================================

-- 1) Seminário ---------------------------------------------------------------
create table if not exists public.seminarios (
    id uuid primary key default gen_random_uuid(),
    tenant_id uuid not null references public.tenants(id) on delete cascade,
    title text not null check (char_length(btrim(title)) > 0),
    description text,
    event_date timestamptz not null,               -- data + horário de início
    registration_end_date date,                    -- último dia p/ inscrição (opcional)
    location text,
    address_street text,
    address_number text,
    address_neighborhood text,
    address_city text,
    address_state text,
    address_zip text,
    image_path text,                               -- bucket event-images
    max_total integer check (max_total is null or max_total > 0),  -- null = sem limite
    inscricoes_encerradas boolean not null default false,
    status text not null default 'rascunho'
        check (status in ('rascunho', 'publicado', 'encerrado')),
    created_by uuid references public.profiles(id) on delete set null,
    created_at timestamptz not null default now(),
    updated_at timestamptz not null default now()
);
create index if not exists seminarios_status_date_idx on public.seminarios (status, event_date);
create index if not exists seminarios_tenant_idx on public.seminarios (tenant_id);

-- 2) Ingressos (um por público: masculino / feminino / todos) -----------------
create table if not exists public.seminario_ingressos (
    id uuid primary key default gen_random_uuid(),
    seminario_id uuid not null references public.seminarios(id) on delete cascade,
    nome text not null check (char_length(btrim(nome)) > 0),
    sexo text check (sexo in ('M', 'F')),          -- null = vale para todos
    price numeric(10,2) not null check (price > 0),
    vagas integer check (vagas is null or vagas > 0),  -- null = sem limite
    ativo boolean not null default true,
    created_at timestamptz not null default now()
);
create index if not exists seminario_ingressos_sem_idx on public.seminario_ingressos (seminario_id);
-- no máximo um ingresso ATIVO por sexo (e um "todos") em cada seminário
create unique index if not exists seminario_ingressos_sexo_uk
    on public.seminario_ingressos (seminario_id, coalesce(sexo, '*')) where ativo;

-- 3) Pagamentos (Asaas) ------------------------------------------------------
create table if not exists public.seminario_pagamentos (
    id uuid primary key default gen_random_uuid(),
    seminario_id uuid not null references public.seminarios(id) on delete cascade,
    tenant_id_organizer uuid not null references public.tenants(id),
    payer_id uuid not null references public.profiles(id),
    qtd_inscricoes integer not null default 1 check (qtd_inscricoes > 0),
    total numeric(10,2) not null check (total > 0),
    fee_unit_snapshot numeric(10,2) not null default 0,
    fee_source text not null default 'NONE'
        check (fee_source in ('SEMINARIO_SPECIFIC', 'GLOBAL_DEFAULT', 'NONE')),
    asaas_payment_id text unique,
    asaas_customer_id text,
    pix_qr_code text,
    pix_payload text,
    pix_expiration timestamptz,
    status text not null default 'PENDING'
        check (status in ('PENDING', 'CONFIRMED', 'PAID', 'CANCELLED', 'EXPIRED', 'AMOUNT_MISMATCH', 'FAILED')),
    fee_pix_snapshot numeric(10,2),
    error_type text,
    error_details jsonb,
    created_at timestamptz not null default now(),
    updated_at timestamptz not null default now()
);
create index if not exists seminario_pagamentos_sem_idx on public.seminario_pagamentos (seminario_id);
create index if not exists seminario_pagamentos_payer_idx on public.seminario_pagamentos (payer_id);

-- 4) Inscrições --------------------------------------------------------------
create table if not exists public.seminario_inscricoes (
    id uuid primary key default gen_random_uuid(),
    seminario_id uuid not null references public.seminarios(id) on delete cascade,
    ingresso_id uuid not null references public.seminario_ingressos(id),
    athlete_id uuid not null references public.profiles(id) on delete cascade,
    price numeric(10,2) not null check (price > 0),      -- preço no momento da reserva
    status text not null default 'aguardando_pagamento'
        check (status in ('aguardando_pagamento', 'pago', 'cancelado', 'expirado')),
    expires_at timestamptz,                               -- fim da reserva da vaga (PIX pendente)
    payment_id uuid references public.seminario_pagamentos(id),
    created_at timestamptz not null default now(),
    updated_at timestamptz not null default now()
);
create index if not exists seminario_inscricoes_sem_idx on public.seminario_inscricoes (seminario_id, status);
create index if not exists seminario_inscricoes_ing_idx on public.seminario_inscricoes (ingresso_id, status);
create index if not exists seminario_inscricoes_athlete_idx on public.seminario_inscricoes (athlete_id);
create index if not exists seminario_inscricoes_payment_idx on public.seminario_inscricoes (payment_id);
-- uma inscrição viva por atleta em cada seminário
create unique index if not exists seminario_inscricoes_viva_uk
    on public.seminario_inscricoes (seminario_id, athlete_id)
    where status in ('aguardando_pagamento', 'pago');

-- 5) RLS ---------------------------------------------------------------------
alter table public.seminarios enable row level security;
alter table public.seminario_ingressos enable row level security;
alter table public.seminario_inscricoes enable row level security;
alter table public.seminario_pagamentos enable row level security;

-- público (anon + logado) lê só seminários publicados e seus ingressos ativos
drop policy if exists "seminarios publicados sao publicos" on public.seminarios;
create policy "seminarios publicados sao publicos" on public.seminarios
    for select to anon, authenticated using (status = 'publicado');

drop policy if exists "ingressos de seminario publicado sao publicos" on public.seminario_ingressos;
create policy "ingressos de seminario publicado sao publicos" on public.seminario_ingressos
    for select to anon, authenticated
    using (ativo and exists (
        select 1 from public.seminarios s
        where s.id = seminario_ingressos.seminario_id and s.status = 'publicado'
    ));

-- atleta lê só o que é dele
drop policy if exists "atleta le suas inscricoes de seminario" on public.seminario_inscricoes;
create policy "atleta le suas inscricoes de seminario" on public.seminario_inscricoes
    for select to authenticated using (athlete_id = (select auth.uid()));

drop policy if exists "atleta le seus pagamentos de seminario" on public.seminario_pagamentos;
create policy "atleta le seus pagamentos de seminario" on public.seminario_pagamentos
    for select to authenticated using (payer_id = (select auth.uid()));

-- Sem policies de INSERT/UPDATE/DELETE: toda escrita é feita pelo servidor com service_role.

-- 6) Reserva atômica de vaga -------------------------------------------------
-- Serializa por seminário (FOR UPDATE) para nunca vender além do limite,
-- mesmo com várias pessoas pagando ao mesmo tempo.
create or replace function public.reservar_vaga_seminario(
    p_seminario uuid,
    p_ingresso uuid,
    p_athlete uuid,
    p_hold_minutes integer default 1440
) returns jsonb
language plpgsql
set search_path = public
as $$
declare
    s public.seminarios%rowtype;
    i public.seminario_ingressos%rowtype;
    v_total integer;
    v_ing integer;
    v_id uuid;
begin
    select * into s from public.seminarios where id = p_seminario for update;
    if not found or s.status <> 'publicado' or s.inscricoes_encerradas then
        return jsonb_build_object('ok', false, 'motivo', 'encerrado');
    end if;
    if s.event_date <= now() then
        return jsonb_build_object('ok', false, 'motivo', 'evento_passado');
    end if;
    if s.registration_end_date is not null
       and s.registration_end_date < (now() at time zone 'America/Cuiaba')::date then
        return jsonb_build_object('ok', false, 'motivo', 'prazo_encerrado');
    end if;

    select * into i from public.seminario_ingressos
     where id = p_ingresso and seminario_id = p_seminario and ativo;
    if not found then
        return jsonb_build_object('ok', false, 'motivo', 'ingresso_invalido');
    end if;

    -- libera reservas vencidas (de qualquer pessoa) antes de contar
    update public.seminario_inscricoes
       set status = 'expirado', updated_at = now()
     where seminario_id = p_seminario
       and status = 'aguardando_pagamento'
       and expires_at is not null and expires_at <= now();

    if exists (
        select 1 from public.seminario_inscricoes
         where seminario_id = p_seminario and athlete_id = p_athlete
           and status in ('aguardando_pagamento', 'pago')
    ) then
        return jsonb_build_object('ok', false, 'motivo', 'ja_inscrito');
    end if;

    select count(*) into v_total from public.seminario_inscricoes
     where seminario_id = p_seminario and status in ('aguardando_pagamento', 'pago');
    select count(*) into v_ing from public.seminario_inscricoes
     where ingresso_id = p_ingresso and status in ('aguardando_pagamento', 'pago');

    if (s.max_total is not null and v_total >= s.max_total)
       or (i.vagas is not null and v_ing >= i.vagas) then
        return jsonb_build_object('ok', false, 'motivo', 'sem_vagas');
    end if;

    insert into public.seminario_inscricoes
        (seminario_id, ingresso_id, athlete_id, price, status, expires_at)
    values
        (p_seminario, p_ingresso, p_athlete, i.price, 'aguardando_pagamento',
         now() + make_interval(mins => p_hold_minutes))
    returning id into v_id;

    return jsonb_build_object('ok', true, 'inscricao_id', v_id, 'price', i.price);
end;
$$;

-- só o servidor (service_role) pode chamar; nunca anon/authenticated
revoke all on function public.reservar_vaga_seminario(uuid, uuid, uuid, integer) from public, anon, authenticated;
grant execute on function public.reservar_vaga_seminario(uuid, uuid, uuid, integer) to service_role;
