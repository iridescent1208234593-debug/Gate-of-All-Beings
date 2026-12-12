begin;

create table public.guild_group_order_templates (
    id text primary key check (length(btrim(id)) between 1 and 120),
    group_name text not null references public.guild_groups(name),
    title text not null check (length(btrim(title)) between 1 and 200),
    deliverable text not null check (length(btrim(deliverable)) between 1 and 5000),
    acceptance text not null check (length(btrim(acceptance)) between 1 and 5000)
);
create index guild_group_order_templates_group_idx on public.guild_group_order_templates(group_name);

alter table public.guild_work_orders
    add column created_by uuid,
    add column assignee uuid,
    add column due_at timestamptz,
    add column progress integer,
    add column revision integer,
    add column template_id text references public.guild_group_order_templates(id),
    add constraint guild_group_order_fields check (
        (created_by is null and assignee is null and due_at is null and progress is null
            and revision is null and template_id is null)
        or (created_by is not null and source_key is null and source_group is not null
            and target_group is not null and length(btrim(acceptance)) between 1 and 5000
            and revision is not null and revision > 0
            and progress is not null and progress between 0 and 100
            and ((status in ('draft', 'ready')) = (assignee is null)))
    );
create index guild_work_orders_source_group_idx on public.guild_work_orders(source_group);
create index guild_work_orders_target_group_idx on public.guild_work_orders(target_group);
create index guild_work_orders_template_idx on public.guild_work_orders(template_id);

-- Keep historical actor UUIDs even if the linked profile or membership is deleted.
create table public.guild_group_order_events (
    order_id bigint not null references public.guild_work_orders(id),
    revision integer not null,
    action text not null check (action in ('create', 'publish', 'claim', 'progress', 'submit', 'accept', 'return')),
    actor uuid not null,
    note text not null,
    progress integer not null check (progress between 0 and 100),
    status text not null check (status in ('draft', 'ready', 'active', 'review', 'done')),
    created_at timestamptz not null default clock_timestamp(),
    request_id uuid not null,
    input jsonb not null,
    primary key (order_id, revision),
    unique (actor, request_id)
);

alter table public.guild_group_order_templates enable row level security;
alter table public.guild_group_order_events enable row level security;
revoke all on public.guild_group_order_templates, public.guild_group_order_events from public, anon, authenticated, service_role;
grant select on public.guild_group_order_templates to authenticated;
grant select, insert, update, delete on public.guild_group_order_templates to service_role;
grant select on public.guild_group_order_events to service_role;
grant select (order_id, revision, action, actor, note, progress, status, created_at)
    on public.guild_group_order_events to authenticated;

create policy group_order_templates_read on public.guild_group_order_templates for select to authenticated using (
    (select public.guild_admin()) or exists (
        select 1 from public.guild_group_members m
        where m.guild_user_id = (select auth.uid()) and m.group_name = guild_group_order_templates.group_name
    )
);
create policy group_order_events_read on public.guild_group_order_events for select to authenticated using (
    exists (select 1 from public.guild_work_orders w where w.id = order_id)
);
alter policy work_orders_read on public.guild_work_orders using (
    (select public.guild_admin()) or exists (
        select 1 from public.guild_group_members m
        where m.guild_user_id = (select auth.uid()) and (
            (status <> 'draft' and m.group_name in (source_group, target_group))
            or (created_by is not null and status = 'draft' and m.group_name = source_group
                and (m.is_lead or created_by = (select auth.uid())))
        )
    )
);

-- Keep the privileged implementation out of the Data API's exposed schemas.
create schema guild_order_internal;
revoke all on schema guild_order_internal from public, anon, authenticated, service_role;
grant usage on schema guild_order_internal to authenticated;

create function guild_order_internal.guild_create_group_order(
    p_title text, p_source text, p_target text, p_template text, p_due timestamptz, p_acceptance text, p_request uuid
) returns bigint
language plpgsql security definer set search_path = '' set timezone = 'UTC' as $$
declare
    caller uuid := auth.uid();
    input_data jsonb := jsonb_build_array(p_title, p_source, p_target, p_template, p_due, p_acceptance);
    template public.guild_group_order_templates;
    prior public.guild_group_order_events;
    order_id bigint;
    whitespace text := E' \t\n\r\f\x0b';
    title_text text := btrim(p_title, whitespace);
    acceptance_text text;
begin
    if caller is null or not exists (
        select 1 from public.guild_group_members
        where guild_user_id = caller and group_name = p_source
    ) then
        raise exception '需要发单组成员权限' using errcode = '42501';
    end if;
    if p_request is null then
        raise exception '缺少请求编号' using errcode = '22023';
    end if;

    -- Serialize an actor's request across both RPCs, including when the order does not exist yet.
    perform pg_advisory_xact_lock(hashtextextended(caller::text || ':' || p_request::text, 0));
    select * into prior from public.guild_group_order_events
        where actor = caller and request_id = p_request;
    if found then
        if prior.action <> 'create' or prior.input is distinct from input_data then
            raise exception '请求编号已用于不同的操作' using errcode = '23505';
        end if;
        return prior.order_id;
    end if;

    if not exists (select 1 from public.guild_groups where name = p_target) then
        raise exception '请选择有效的接单组' using errcode = '22023';
    end if;
    if p_template is not null then
        select * into template from public.guild_group_order_templates
            where id = p_template and group_name = p_source;
        if not found then
            raise exception '请选择发单组的模板' using errcode = '22023';
        end if;
    end if;
    acceptance_text := coalesce(nullif(btrim(p_acceptance, whitespace), ''), template.acceptance);
    if coalesce(length(title_text), 0) not between 1 and 200
        or coalesce(length(acceptance_text), 0) not between 1 and 5000 then
        raise exception '请填写工单标题和验收条件' using errcode = '22023';
    end if;
    if p_due is not null and not isfinite(p_due) then
        raise exception '请填写有效的截止日期' using errcode = '22023';
    end if;

    insert into public.guild_work_orders (
        title, source_group, target_group, template_id, due_at, acceptance, created_by, progress, revision
    ) values (title_text, p_source, p_target, template.id, p_due, acceptance_text, caller, 0, 1)
        returning id into order_id;
    insert into public.guild_group_order_events (order_id, revision, action, actor, note, progress, status, request_id, input)
        values (order_id, 1, 'create', caller, coalesce(template.deliverable, ''), 0, 'draft', p_request, input_data);
    return order_id;
end;
$$;

create function guild_order_internal.guild_move_group_order(
    p_id bigint, p_revision integer, p_action text, p_note text, p_progress integer, p_request uuid
) returns integer
language plpgsql security definer set search_path = '' as $$
declare
    caller uuid := auth.uid();
    input_data jsonb := jsonb_build_array(p_id, p_revision, p_action, p_note, p_progress);
    note_text text := coalesce(btrim(p_note, E' \t\n\r\f\x0b'), '');
    work_order public.guild_work_orders;
    prior public.guild_group_order_events;
    expected_status text;
    next_status text;
    next_progress integer;
    next_revision integer;
begin
    if caller is null then
        raise exception '工单不可操作' using errcode = '42501';
    end if;
    if p_request is null or coalesce(p_revision, 0) < 1
        or p_action is null or p_action not in ('publish', 'claim', 'progress', 'submit', 'accept', 'return') then
        raise exception '请求编号、版本或操作无效' using errcode = '22023';
    end if;

    perform pg_advisory_xact_lock(hashtextextended(caller::text || ':' || p_request::text, 0));
    select * into work_order from public.guild_work_orders w
        where w.id = p_id and w.created_by is not null
            and exists (
                select 1 from public.guild_group_members m where m.guild_user_id = caller and (
                    (p_action in ('publish', 'accept', 'return') and m.group_name = w.source_group and m.is_lead)
                    or (p_action in ('claim', 'progress', 'submit') and w.status <> 'draft' and m.group_name = w.target_group)
                )
            )
        for update;
    if not found then
        raise exception '工单不可操作' using errcode = '42501';
    end if;
    if p_action in ('progress', 'submit') and work_order.assignee is distinct from caller then
        raise exception '工单不可操作' using errcode = '42501';
    end if;
    if p_action in ('accept', 'return') and work_order.assignee = caller then
        raise exception '请由另一位发单组负责人验收' using errcode = '42501';
    end if;

    select * into prior from public.guild_group_order_events
        where actor = caller and request_id = p_request;
    if found then
        if prior.action is distinct from p_action or prior.input is distinct from input_data then
            raise exception '请求编号已用于不同的操作' using errcode = '23505';
        end if;
        return prior.revision;
    end if;
    if p_revision <> work_order.revision then
        raise exception '工单版本已更新，请刷新后重试' using errcode = '40001';
    end if;

    select v.from_status, v.to_status into expected_status, next_status
        from (values
            ('publish', 'draft', 'ready'),
            ('claim', 'ready', 'active'),
            ('progress', 'active', 'active'),
            ('submit', 'active', 'review'),
            ('accept', 'review', 'done'),
            ('return', 'review', 'active')
        ) v(action, from_status, to_status) where v.action = p_action;
    if work_order.status <> expected_status then
        raise exception '工单当前状态不可操作' using errcode = '22023';
    end if;
    if length(note_text) > 5000 or (p_action in ('submit', 'return') and note_text = '') then
        raise exception '请填写交付内容或退回原因，最多 5000 字' using errcode = '22023';
    end if;
    if (p_action = 'progress' and coalesce(p_progress, -1) not between 0 and 100)
        or (p_action <> 'progress' and p_progress is not null) then
        raise exception '进度必须是 0 到 100 的整数，且只在更新进度时填写' using errcode = '22023';
    end if;

    next_progress := case p_action when 'progress' then p_progress when 'submit' then 100 else work_order.progress end;
    update public.guild_work_orders
        set status = next_status,
            assignee = case when p_action = 'claim' then caller else assignee end,
            progress = next_progress,
            deliverable = case when p_action = 'submit' then note_text else deliverable end,
            review_note = case when p_action in ('accept', 'return') then note_text else review_note end,
            revision = revision + 1
        where id = p_id
        returning revision into next_revision;
    insert into public.guild_group_order_events (order_id, revision, action, actor, note, progress, status, request_id, input)
        values (p_id, next_revision, p_action, caller, note_text, next_progress, next_status, p_request, input_data);
    return next_revision;
end;
$$;

create function public.guild_create_group_order(
    p_title text, p_source text, p_target text, p_template text, p_due timestamptz, p_acceptance text, p_request uuid
) returns bigint
language sql security invoker set search_path = '' as $$
    select guild_order_internal.guild_create_group_order(p_title, p_source, p_target, p_template, p_due, p_acceptance, p_request);
$$;
create function public.guild_move_group_order(
    p_id bigint, p_revision integer, p_action text, p_note text, p_progress integer, p_request uuid
) returns integer
language sql security invoker set search_path = '' as $$
    select guild_order_internal.guild_move_group_order(p_id, p_revision, p_action, p_note, p_progress, p_request);
$$;
revoke all on function
    guild_order_internal.guild_create_group_order(text,text,text,text,timestamptz,text,uuid),
    guild_order_internal.guild_move_group_order(bigint,integer,text,text,integer,uuid),
    public.guild_create_group_order(text,text,text,text,timestamptz,text,uuid),
    public.guild_move_group_order(bigint,integer,text,text,integer,uuid)
    from public, anon, authenticated, service_role;
grant execute on function
    guild_order_internal.guild_create_group_order(text,text,text,text,timestamptz,text,uuid),
    guild_order_internal.guild_move_group_order(bigint,integer,text,text,integer,uuid),
    public.guild_create_group_order(text,text,text,text,timestamptz,text,uuid),
    public.guild_move_group_order(bigint,integer,text,text,integer,uuid)
    to authenticated;

-- Managed orders must use the new permission, revision and audit checks.
create or replace function public.guild_advance_work_order(p_id bigint, p_status text, p_note text default '')
returns void language plpgsql security definer set search_path = '' as $$
declare
    order_row public.guild_work_orders;
    expected_group text;
begin
    if auth.uid() is null then raise exception '需要登录工单账号'; end if;
    select * into order_row from public.guild_work_orders where id = p_id for update;
    if order_row.id is null or order_row.created_by is not null then raise exception '工单不可操作'; end if;
    expected_group := case
        when (order_row.status, p_status) in (('ready','active'), ('active','review'))
            then order_row.target_group
        when (order_row.status, p_status) in (('review','done'), ('review','active'))
            then order_row.source_group
    end;
    if (order_row.status, p_status) = ('draft','ready') and public.guild_admin() then
        if order_row.source_group is null or order_row.target_group is null
            or length(btrim(order_row.acceptance)) = 0
            or exists (
                select 1 from (values (order_row.source_group), (order_row.target_group)) g(name)
                where not exists (
                    select 1 from public.guild_group_members m
                    where m.group_name = g.name and m.is_lead
                )
            )
        then raise exception '请先确认制作组、交接组、负责人和验收条件'; end if;
    elsif expected_group is null or not exists (
        select 1 from public.guild_group_members
        where group_name = expected_group and guild_user_id = auth.uid() and is_lead
    ) then
        raise exception '工单不可操作';
    end if;
    if ((order_row.status, p_status) in (('active','review'), ('review','active')))
        and length(btrim(coalesce(p_note, ''))) = 0 then
        raise exception '请填写交付内容或退回原因';
    end if;
    update public.guild_work_orders
        set status = p_status,
            deliverable = case when p_status = 'review' then btrim(p_note) else deliverable end,
            review_note = case when order_row.status = 'review' then coalesce(btrim(p_note), '') else review_note end
        where id = p_id;
end;
$$;
create or replace function public.guild_save_work_order(p_id bigint, p_title text, p_source text, p_target text, p_acceptance text)
returns void language plpgsql security definer set search_path = '' as $$
begin
    if not public.guild_admin() then raise exception '需要工单管理员权限'; end if;
    if p_id is null then
        insert into public.guild_work_orders(title, source_group, target_group, acceptance)
            values (p_title, p_source, p_target, p_acceptance);
    else
        update public.guild_work_orders
            set title = p_title, source_group = p_source, target_group = p_target, acceptance = p_acceptance
            where id = p_id and status = 'draft' and created_by is null;
        if not found then raise exception '仅可编辑草稿'; end if;
    end if;
end;
$$;
commit;
