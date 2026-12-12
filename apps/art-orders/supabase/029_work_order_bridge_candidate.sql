-- Candidate installation only. Binds a synthetic draft to one ordinary Auth UID and canary.
begin;

create schema guild_bridge_private;
revoke all on schema guild_bridge_private from public, anon, authenticated, service_role;

create table guild_bridge_private.work_order_bindings (
    run_id uuid primary key,
    order_id bigint not null unique references public.guild_work_orders(id) on delete cascade,
    operator_id uuid not null references auth.users(id) on delete cascade
);
alter table guild_bridge_private.work_order_bindings enable row level security;
revoke all on guild_bridge_private.work_order_bindings from public, anon, authenticated, service_role;

create function guild_bridge_private.can_read(p_run_id uuid, p_order_id bigint)
returns boolean language sql stable set search_path = ''
as $$
    select exists (
        select 1 from guild_bridge_private.work_order_bindings binding
        join public.guild_profiles profile on profile.id = binding.operator_id
        where binding.run_id = p_run_id and binding.order_id = p_order_id
            and binding.operator_id = (select auth.uid()) and profile.active and profile.role = 'artist'
    );
$$;

create function guild_bridge_private.read_work_order(p_run_id uuid, p_order_id bigint)
returns table(id bigint, source_key text, status text, title text, version text)
language sql stable security definer set search_path = ''
as $$
    select candidate.id, candidate.source_key, candidate.status, candidate.title, candidate.xmin::text
    from public.guild_work_orders candidate
    where candidate.id = p_order_id and candidate.source_key = 'collab-bridge-canary:' || p_run_id::text
        and candidate.status = 'draft' and candidate.source_group is null and candidate.target_group is null
        and candidate.acceptance = '' and candidate.deliverable = '' and candidate.review_note = ''
        and guild_bridge_private.can_read(p_run_id, p_order_id);
$$;

create function guild_bridge_private.update_work_order_title(
    p_run_id uuid, p_order_id bigint, p_expected_version text, p_title text
)
returns table(id bigint, source_key text, status text, title text, version text)
language plpgsql security definer set search_path = ''
as $$
begin
    if p_title is null or char_length(p_title) not between 1 and 256 or p_title ~ '^[[:space:]]|[[:space:]]$'
        or p_expected_version is null or p_expected_version !~ '^[0-9]{1,10}$'
    then
        raise exception 'Invalid candidate title or row version' using errcode = '22023';
    end if;

    perform 1 from guild_bridge_private.work_order_bindings binding
        join public.guild_profiles profile on profile.id = binding.operator_id
        where binding.run_id = p_run_id and binding.order_id = p_order_id
            and binding.operator_id = (select auth.uid()) and profile.active and profile.role = 'artist'
        for share of binding, profile;
    if not found then
        raise exception 'Candidate work order unavailable' using errcode = '42501';
    end if;

    return query update public.guild_work_orders candidate
        set title = p_title
        where candidate.id = p_order_id and candidate.source_key = 'collab-bridge-canary:' || p_run_id::text
            and candidate.status = 'draft' and candidate.source_group is null and candidate.target_group is null
            and candidate.acceptance = '' and candidate.deliverable = '' and candidate.review_note = ''
            and candidate.xmin::text = p_expected_version and candidate.title <> p_title
        returning candidate.id, candidate.source_key, candidate.status, candidate.title, candidate.xmin::text;
    if not found then
        raise exception 'Candidate work order changed or is ineligible' using errcode = 'PT409';
    end if;
end;
$$;

create function public.guild_read_bridge_work_order(p_run_id uuid, p_order_id bigint)
returns table(id bigint, source_key text, status text, title text, version text)
language sql stable security invoker set search_path = ''
as $$ select * from guild_bridge_private.read_work_order(p_run_id, p_order_id); $$;

create function public.guild_update_bridge_work_order_title(
    p_run_id uuid, p_order_id bigint, p_expected_version text, p_title text
)
returns table(id bigint, source_key text, status text, title text, version text)
language sql security invoker set search_path = ''
as $$
    select * from guild_bridge_private.update_work_order_title(p_run_id, p_order_id, p_expected_version, p_title);
$$;

revoke all on all functions in schema guild_bridge_private from public, anon, authenticated, service_role;
revoke all on function public.guild_read_bridge_work_order(uuid,bigint),
    public.guild_update_bridge_work_order_title(uuid,bigint,text,text) from public, anon, authenticated, service_role;
grant usage on schema guild_bridge_private to authenticated;
grant execute on function guild_bridge_private.read_work_order(uuid,bigint),
    guild_bridge_private.update_work_order_title(uuid,bigint,text,text),
    public.guild_read_bridge_work_order(uuid,bigint),
    public.guild_update_bridge_work_order_title(uuid,bigint,text,text) to authenticated;

commit;
