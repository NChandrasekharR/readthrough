-- Bounce: private article links with paragraph-level drop-off.
-- Tables live in a schema the API does not expose. Everything goes through the functions below.

create schema if not exists app;
revoke all on schema app from public, anon, authenticated;

create table app.editors (
  email     text primary key check (email = lower(email)),
  role      text not null default 'editor' check (role in ('owner', 'editor')),
  added_at  timestamptz not null default now()
);

create table app.articles (
  id         uuid primary key default gen_random_uuid(),
  password   text not null check (length(password) between 6 and 100),
  created_by text not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table app.versions (
  id         uuid primary key default gen_random_uuid(),
  article_id uuid not null references app.articles on delete cascade,
  number     int not null,
  title      text not null default '',
  standfirst text not null default '',
  blocks     jsonb not null default '[]' check (jsonb_typeof(blocks) = 'array'),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (article_id, number)
);

create table app.readers (
  id              uuid primary key default gen_random_uuid(),
  version_id      uuid not null references app.versions on delete cascade,
  name            text not null check (length(name) between 1 and 80),
  token           text not null unique default replace(gen_random_uuid()::text, '-', ''),
  created_at      timestamptz not null default now(),
  expires_at      timestamptz not null default now() + interval '14 days',
  revoked_at      timestamptz,
  failed_attempts int not null default 0,
  locked_until    timestamptz
);
create index on app.readers (version_id);

create table app.sessions (
  id           uuid primary key default gen_random_uuid(),
  reader_id    uuid not null references app.readers on delete cascade,
  device       text not null default 'desktop' check (device in ('phone', 'desktop')),
  started_at   timestamptz not null default now(),
  last_seen_at timestamptz not null default now()
);
create index on app.sessions (reader_id);

create table app.block_time (
  session_id uuid not null references app.sessions on delete cascade,
  block_id   text not null,
  ms         int  not null,
  primary key (session_id, block_id)
);

create table app.stops (
  id         bigint generated always as identity primary key,
  reader_id  uuid not null references app.readers on delete cascade,
  kind       text not null check (kind in ('stopped', 'finished')),
  block_id   text,
  comment    text not null default '',
  created_at timestamptz not null default now(),
  resumed_at timestamptz
);
create index on app.stops (reader_id);

-- A read-only link to one version's results. Names stay hidden unless the writer turns them on.
create table app.reports (
  version_id      uuid primary key references app.versions on delete cascade,
  token           text not null unique default replace(gen_random_uuid()::text, '-', ''),
  show_names      boolean not null default false,
  created_at      timestamptz not null default now(),
  failed_attempts int not null default 0,
  locked_until    timestamptz
);

alter table app.editors    enable row level security;
alter table app.articles   enable row level security;
alter table app.versions   enable row level security;
alter table app.readers    enable row level security;
alter table app.sessions   enable row level security;
alter table app.block_time enable row level security;
alter table app.stops      enable row level security;
alter table app.reports    enable row level security;

-- ---------------------------------------------------------------- editors

-- An editor is someone on the allow-list who signed in through Google.
create function app.editor_email() returns text
language sql stable security definer set search_path = '' as $$
  select e.email from app.editors e
  where e.email = lower(auth.jwt() ->> 'email')
    and coalesce((auth.jwt() -> 'app_metadata' -> 'providers') ? 'google', false)
$$;

create function app.require_editor() returns text
language plpgsql stable security definer set search_path = '' as $$
declare v text := app.editor_email();
begin
  if v is null then raise exception 'not_allowed' using errcode = '42501'; end if;
  return v;
end $$;

create function public.whoami() returns jsonb
language sql stable security definer set search_path = '' as $$
  select to_jsonb(x) from (
    select e.email, e.role from app.editors e where e.email = app.editor_email()) x
$$;

create function public.list_articles() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  perform app.require_editor();
  return coalesce((
    select jsonb_agg(to_jsonb(x) order by x.updated_at desc) from (
      select a.id, a.updated_at, v.title, v.number as version, r.readers, r.opened, r.finished, r.stopped
      from app.articles a
      join lateral (select * from app.versions where article_id = a.id order by number desc limit 1) v on true
      left join lateral (
        select count(*)::int as readers,
               count(*) filter (where exists (select 1 from app.sessions s where s.reader_id = rd.id))::int as opened,
               count(*) filter (where st.kind = 'finished')::int as finished,
               count(*) filter (where st.kind = 'stopped')::int as stopped
        from app.readers rd
        join app.versions vv on vv.id = rd.version_id and vv.article_id = a.id
        left join lateral (select kind from app.stops where reader_id = rd.id and resumed_at is null
                           order by id desc limit 1) st on true
      ) r on true
    ) x), '[]'::jsonb);
end $$;

create function public.get_article(p_article uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  perform app.require_editor();
  return (
    select jsonb_build_object('id', a.id, 'password', a.password, 'versions', (
      select jsonb_agg(jsonb_build_object(
        'id', v.id, 'number', v.number, 'title', v.title, 'standfirst', v.standfirst,
        'blocks', v.blocks, 'updated_at', v.updated_at,
        'readers', (select count(*) from app.readers r where r.version_id = v.id)
      ) order by v.number desc)
      from app.versions v where v.article_id = a.id))
    from app.articles a where a.id = p_article);
end $$;

create function public.create_article(p_title text, p_standfirst text, p_blocks jsonb, p_password text) returns uuid
language plpgsql security definer set search_path = '' as $$
declare v_id uuid; v_who text := app.require_editor();
begin
  insert into app.articles (password, created_by) values (p_password, v_who) returning id into v_id;
  insert into app.versions (article_id, number, title, standfirst, blocks)
  values (v_id, 1, left(coalesce(p_title, ''), 300), left(coalesce(p_standfirst, ''), 1000), p_blocks);
  return v_id;
end $$;

-- Text is fixed once a version has readers, so results always match what people read.
create function public.save_version(p_version uuid, p_title text, p_standfirst text, p_blocks jsonb) returns void
language plpgsql security definer set search_path = '' as $$
declare v_article uuid;
begin
  perform app.require_editor();
  select article_id into v_article from app.versions where id = p_version for update;
  if v_article is null then raise exception 'not_found'; end if;
  if exists (select 1 from app.readers where version_id = p_version) then raise exception 'version_locked'; end if;
  update app.versions set title = left(coalesce(p_title, ''), 300), standfirst = left(coalesce(p_standfirst, ''), 1000),
         blocks = p_blocks, updated_at = now() where id = p_version;
  update app.articles set updated_at = now() where id = v_article;
end $$;

create function public.new_version(p_article uuid) returns uuid
language plpgsql security definer set search_path = '' as $$
declare v_id uuid;
begin
  perform app.require_editor();
  perform 1 from app.articles where id = p_article for update;
  insert into app.versions (article_id, number, title, standfirst, blocks)
  select article_id, number + 1, title, standfirst, blocks
  from app.versions where article_id = p_article order by number desc limit 1
  returning id into v_id;
  update app.articles set updated_at = now() where id = p_article;
  return v_id;
end $$;

create function public.set_password(p_article uuid, p_password text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform app.require_editor();
  update app.articles set password = p_password where id = p_article;
end $$;

create function public.add_readers(p_version uuid, p_names text[]) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform app.require_editor();
  perform 1 from app.versions where id = p_version for update;
  insert into app.readers (version_id, name)
  select p_version, left(btrim(n), 80) from unnest(p_names[1:50]) n where btrim(n) <> '';
end $$;

-- Turning a link back on also gives it a fresh two weeks.
create function public.set_reader_active(p_reader uuid, p_active boolean) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform app.require_editor();
  update app.readers set
    revoked_at = case when p_active then null else now() end,
    expires_at = case when p_active then now() + interval '14 days' else expires_at end,
    failed_attempts = 0, locked_until = null
  where id = p_reader;
end $$;

create function public.delete_article(p_article uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform app.require_editor();
  delete from app.articles where id = p_article;
end $$;

create function app.results(p_version uuid) returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce((
    select jsonb_agg(jsonb_build_object(
      'id', r.id, 'name', r.name, 'token', r.token, 'created_at', r.created_at,
      'expires_at', r.expires_at, 'revoked_at', r.revoked_at,
      'visits', (select count(*) from app.sessions s where s.reader_id = r.id),
      'last_seen_at', (select max(s.last_seen_at) from app.sessions s where s.reader_id = r.id),
      'devices', (select coalesce(jsonb_agg(distinct s.device), '[]') from app.sessions s where s.reader_id = r.id),
      'times', (select coalesce(jsonb_object_agg(t.block_id, t.ms), '{}') from (
                  select bt.block_id, sum(bt.ms) as ms from app.block_time bt
                  join app.sessions s on s.id = bt.session_id
                  where s.reader_id = r.id group by bt.block_id) t),
      'stops', (select coalesce(jsonb_agg(jsonb_build_object(
                  'kind', x.kind, 'block', x.block_id, 'comment', x.comment, 'at', x.created_at,
                  'resumed', x.resumed_at is not null) order by x.id), '[]')
                from app.stops x where x.reader_id = r.id)
    ) order by r.created_at, r.name)
    from app.readers r where r.version_id = p_version), '[]'::jsonb)
$$;

create function public.get_results(p_version uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  perform app.require_editor();
  return app.results(p_version);
end $$;

create function public.get_report_link(p_version uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  perform app.require_editor();
  return (select jsonb_build_object('token', token, 'show_names', show_names) from app.reports where version_id = p_version);
end $$;

-- Turning a link off deletes it, so turning it on again always makes a new address.
create function public.set_report_link(p_version uuid, p_on boolean, p_names boolean) returns jsonb
language plpgsql security definer set search_path = '' as $$
begin
  perform app.require_editor();
  if p_on then
    insert into app.reports (version_id, show_names) values (p_version, coalesce(p_names, false))
    on conflict (version_id) do update set show_names = excluded.show_names;
  else
    delete from app.reports where version_id = p_version;
  end if;
  return public.get_report_link(p_version);
end $$;

-- ---------------------------------------------------------------- readers

create function app.article_payload(p_reader uuid, p_session uuid) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'session', p_session, 'reader', r.name, 'title', v.title, 'standfirst', v.standfirst, 'blocks', v.blocks,
    'times', (select coalesce(jsonb_object_agg(block_id, ms), '{}') from app.block_time where session_id = p_session),
    'ended', (select x.kind from app.stops x where x.reader_id = r.id and x.resumed_at is null order by x.id desc limit 1),
    'last_block', (select bt.block_id from app.block_time bt
                   join app.sessions s on s.id = bt.session_id and s.reader_id = r.id
                   join lateral jsonb_array_elements(v.blocks) with ordinality b(j, n) on b.j ->> 'id' = bt.block_id
                   where bt.ms > 1500 order by b.n desc limit 1))
  from app.readers r join app.versions v on v.id = r.version_id where r.id = p_reader
$$;

-- Same answer for a bad link and a revoked one. Ten wrong passwords locks that link for 15 minutes.
create function public.open_article(p_token text, p_password text, p_device text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare r app.readers; v_password text; v_session uuid;
begin
  select * into r from app.readers where token = p_token for update;
  if r.id is null or r.revoked_at is not null or r.expires_at < now() then
    return jsonb_build_object('error', 'link_closed');
  end if;
  if r.locked_until > now() then return jsonb_build_object('error', 'locked'); end if;

  select a.password into v_password from app.versions v join app.articles a on a.id = v.article_id where v.id = r.version_id;
  if lower(btrim(coalesce(p_password, ''))) is distinct from lower(v_password) then
    update app.readers set
      failed_attempts = case when failed_attempts >= 9 then 0 else failed_attempts + 1 end,
      locked_until    = case when failed_attempts >= 9 then now() + interval '15 minutes' end
    where id = r.id;
    return jsonb_build_object('error', case when r.failed_attempts >= 9 then 'locked' else 'wrong_password' end);
  end if;

  update app.readers set failed_attempts = 0, locked_until = null where id = r.id;
  insert into app.sessions (reader_id, device)
  values (r.id, case when p_device = 'phone' then 'phone' else 'desktop' end) returning id into v_session;
  return app.article_payload(r.id, v_session);
end $$;

-- Someone the writer shared the report with. Reader links never leave the server, and neither do hidden names.
create function public.open_report(p_token text, p_password text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare s app.reports; v_password text;
begin
  select * into s from app.reports where token = p_token for update;
  if s.version_id is null then return jsonb_build_object('error', 'link_closed'); end if;
  if s.locked_until > now() then return jsonb_build_object('error', 'locked'); end if;
  select a.password into v_password from app.versions v join app.articles a on a.id = v.article_id where v.id = s.version_id;
  if lower(btrim(coalesce(p_password, ''))) is distinct from lower(v_password) then
    update app.reports set
      failed_attempts = case when failed_attempts >= 9 then 0 else failed_attempts + 1 end,
      locked_until    = case when failed_attempts >= 9 then now() + interval '15 minutes' end
    where version_id = s.version_id;
    return jsonb_build_object('error', case when s.failed_attempts >= 9 then 'locked' else 'wrong_password' end);
  end if;
  update app.reports set failed_attempts = 0, locked_until = null where version_id = s.version_id;
  return (
    select jsonb_build_object('number', v.number, 'title', v.title, 'standfirst', v.standfirst, 'blocks', v.blocks, 'readers', (
      select coalesce(jsonb_agg(jsonb_build_object(
        'id', e.n, 'name', case when s.show_names then e.j ->> 'name' else 'Reader ' || e.n end,
        'visits', e.j -> 'visits', 'last_seen_at', e.j -> 'last_seen_at', 'times', e.j -> 'times', 'stops', e.j -> 'stops') order by e.n), '[]')
      from jsonb_array_elements(app.results(s.version_id)) with ordinality e(j, n)))
    from app.versions v where v.id = s.version_id);
end $$;

create function app.live_reader(p_session uuid) returns uuid
language sql stable security definer set search_path = '' as $$
  select r.id from app.sessions s join app.readers r on r.id = s.reader_id
  where s.id = p_session and r.revoked_at is null and r.expires_at > now()
$$;

create function public.resume_article(p_session uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare v_reader uuid := app.live_reader(p_session);
begin
  if v_reader is null then return jsonb_build_object('error', 'link_closed'); end if;
  return app.article_payload(v_reader, p_session);
end $$;

-- Totals are cumulative per visit, so a repeated or late request can't double count.
create function public.record_reading(p_session uuid, p_totals jsonb) returns boolean
language plpgsql security definer set search_path = '' as $$
declare v_reader uuid := app.live_reader(p_session);
begin
  if v_reader is null or jsonb_typeof(p_totals) <> 'object' then return false; end if;
  insert into app.block_time (session_id, block_id, ms)
  select p_session, b.j ->> 'id', least(greatest((p_totals ->> (b.j ->> 'id'))::numeric, 0), 1800000)::int
  from app.readers r join app.versions v on v.id = r.version_id,
       lateral jsonb_array_elements(v.blocks) b(j)
  where r.id = v_reader and jsonb_typeof(p_totals -> (b.j ->> 'id')) = 'number'
  on conflict (session_id, block_id) do update set ms = greatest(app.block_time.ms, excluded.ms);
  update app.sessions set last_seen_at = now() where id = p_session;
  return true;
end $$;

create function public.record_stop(p_session uuid, p_kind text, p_block text, p_comment text) returns boolean
language plpgsql security definer set search_path = '' as $$
declare v_reader uuid := app.live_reader(p_session);
begin
  if v_reader is null then return false; end if;
  update app.stops set resumed_at = now() where reader_id = v_reader and resumed_at is null;
  insert into app.stops (reader_id, kind, block_id, comment)
  values (v_reader, p_kind, left(p_block, 40), left(btrim(coalesce(p_comment, '')), 4000));
  update app.sessions set last_seen_at = now() where id = p_session;
  return true;
end $$;

create function public.undo_stop(p_session uuid) returns boolean
language plpgsql security definer set search_path = '' as $$
declare v_reader uuid := app.live_reader(p_session);
begin
  if v_reader is null then return false; end if;
  update app.stops set resumed_at = now() where reader_id = v_reader and resumed_at is null;
  return true;
end $$;

-- ---------------------------------------------------------------- who may call what

revoke execute on all functions in schema app from public, anon, authenticated;
do $$
declare f record;
begin
  for f in
    select p.oid::regprocedure as sig, p.proname from pg_proc p
    where p.pronamespace = 'public'::regnamespace and p.proname in (
      'whoami','list_articles','get_article','create_article','save_version','new_version','set_password',
      'add_readers','set_reader_active','delete_article','get_results','get_report_link','set_report_link',
      'open_article','open_report','resume_article','record_reading','record_stop','undo_stop')
  loop
    execute format('revoke execute on function %s from public, anon, authenticated', f.sig);
    if f.proname in ('open_article','open_report','resume_article','record_reading','record_stop','undo_stop') then
      execute format('grant execute on function %s to anon, authenticated', f.sig);
    else
      execute format('grant execute on function %s to authenticated', f.sig);
    end if;
  end loop;
end $$;
