-- The landing page's waitlist, and limits on tries per visitor.

-- The server can add to this and has no way to read it back. Look at it in the database itself.
create table app.waitlist (
  email      text primary key check (length(email) between 6 and 254),
  writes     text not null default '' check (length(writes) <= 300),
  created_at timestamptz not null default now()
);

-- Recent sign-in and waitlist tries. `who` is a keyed hash of the visitor's network address. Rows go after a day.
create table app.tries (
  id   bigint generated always as identity primary key,
  kind text not null check (kind in ('sign_in', 'waitlist')),
  who  text not null,
  name text not null default '',
  at   timestamptz not null default now()
);
create index on app.tries (kind, at);

alter table app.waitlist enable row level security;
alter table app.tries enable row level security;

-- Counts a sign-in try. False means wait. Eight wrong tries hold up that visitor, not the writer:
-- a stranger guessing at a username can't lock its owner out. `p_known` is a device that has signed in as them before.
create function app.may_sign_in(p_who text, p_name text, p_known boolean) returns boolean
language plpgsql as $$
declare mine int; visitor int; everyone int;
begin
  perform pg_advisory_xact_lock(hashtext('sign_in' || p_name));
  delete from app.tries where at < now() - interval '1 day';
  select count(*) filter (where who = p_who and name = p_name), count(*) filter (where who = p_who), count(*) filter (where name = p_name)
    into mine, visitor, everyone
    from app.tries where kind = 'sign_in' and at > now() - interval '15 minutes' and (who = p_who or name = p_name);
  if mine >= 8 or visitor >= 40 or (everyone >= 100 and not p_known) then return false; end if;
  insert into app.tries (kind, who, name) values ('sign_in', p_who, p_name);
  return true;
end $$;

-- The answer is the same whether or not the address was already there.
create function app.join_waitlist(p_who text, p_email text, p_writes text) returns boolean
language plpgsql as $$
begin
  perform pg_advisory_xact_lock(hashtext('waitlist'));
  if (select count(*) filter (where who = p_who and at > now() - interval '1 hour') >= 20 or count(*) >= 2000
      from app.tries where kind = 'waitlist' and at > now() - interval '1 day') then return false; end if;
  insert into app.tries (kind, who) values ('waitlist', p_who);
  insert into app.waitlist (email, writes) values (p_email, p_writes) on conflict (email) do nothing;
  return true;
end $$;
