-- たびおり: 共有・同期用スキーマ
-- すべてのテーブルで RLS を有効化し、旅行メンバーだけがデータにアクセスできるようにする。

create extension if not exists pgcrypto;

-- ===== プロフィール =====
create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  display_name text not null default '' check (char_length(display_name) <= 60),
  updated_at timestamptz not null default now()
);
alter table public.profiles enable row level security;

-- ===== 旅行・メンバー =====
create table if not exists public.trips (
  id uuid primary key,
  owner_id uuid not null references auth.users(id) on delete cascade,
  name text not null default '' check (char_length(name) <= 200),
  created_at timestamptz not null default now()
);
alter table public.trips enable row level security;

create table if not exists public.trip_members (
  trip_id uuid not null references public.trips(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  role text not null check (role in ('owner', 'editor', 'viewer')),
  joined_at timestamptz not null default now(),
  primary key (trip_id, user_id)
);
alter table public.trip_members enable row level security;
create index if not exists trip_members_user_idx on public.trip_members(user_id);

create table if not exists public.trip_invites (
  token text primary key default encode(gen_random_bytes(18), 'hex'),
  trip_id uuid not null references public.trips(id) on delete cascade,
  role text not null check (role in ('editor', 'viewer')),
  email text check (email is null or char_length(email) <= 320),
  created_by uuid not null references auth.users(id) on delete cascade,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null default now() + interval '14 days',
  accepted_by uuid references auth.users(id),
  accepted_at timestamptz
);
alter table public.trip_invites enable row level security;

-- ===== 同期レコード（予定・支出など全種類を1テーブルで管理） =====
create sequence if not exists public.records_rev_seq;
create table if not exists public.records (
  id uuid primary key,
  trip_id uuid not null references public.trips(id) on delete cascade,
  kind text not null check (kind in ('trips','plans','flights','hotels','expenses','packing','tasks','docs','journal','attachments')),
  data jsonb not null check (pg_column_size(data) < 200000),
  deleted boolean not null default false,
  version bigint not null default 1,
  rev bigint not null default nextval('public.records_rev_seq'),
  updated_by uuid references auth.users(id),
  updated_at timestamptz not null default now()
);
alter table public.records enable row level security;
create index if not exists records_trip_rev_idx on public.records(trip_id, rev);

-- ===== 権限判定（RLS の再帰を避けるため security definer） =====
create or replace function public.trip_role(p_trip uuid)
returns text language sql stable security definer set search_path = public as $$
  select role from public.trip_members where trip_id = p_trip and user_id = auth.uid()
$$;
create or replace function public.is_member(p_trip uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists(select 1 from public.trip_members where trip_id = p_trip and user_id = auth.uid())
$$;
create or replace function public.can_edit(p_trip uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists(select 1 from public.trip_members where trip_id = p_trip and user_id = auth.uid() and role in ('owner','editor'))
$$;
create or replace function public.is_owner(p_trip uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists(select 1 from public.trip_members where trip_id = p_trip and user_id = auth.uid() and role = 'owner')
$$;

-- ===== RLS ポリシー =====
drop policy if exists "profiles: read co-members" on public.profiles;
create policy "profiles: read co-members" on public.profiles for select using (
  id = auth.uid() or exists (
    select 1 from public.trip_members a join public.trip_members b on a.trip_id = b.trip_id
    where a.user_id = auth.uid() and b.user_id = profiles.id
  )
);
drop policy if exists "profiles: upsert self" on public.profiles;
create policy "profiles: upsert self" on public.profiles for insert with check (id = auth.uid());
drop policy if exists "profiles: update self" on public.profiles;
create policy "profiles: update self" on public.profiles for update using (id = auth.uid()) with check (id = auth.uid());

drop policy if exists "trips: members read" on public.trips;
create policy "trips: members read" on public.trips for select using (public.is_member(id));
drop policy if exists "trips: owner update" on public.trips;
create policy "trips: owner update" on public.trips for update using (public.is_owner(id));
drop policy if exists "trips: owner delete" on public.trips;
create policy "trips: owner delete" on public.trips for delete using (public.is_owner(id));
-- 作成は create_shared_trip() 経由のみ

drop policy if exists "members: read" on public.trip_members;
create policy "members: read" on public.trip_members for select using (public.is_member(trip_id));
drop policy if exists "members: owner update" on public.trip_members;
create policy "members: owner update" on public.trip_members for update using (public.is_owner(trip_id) and user_id <> auth.uid()) with check (role in ('editor','viewer'));
drop policy if exists "members: owner remove or self leave" on public.trip_members;
create policy "members: owner remove or self leave" on public.trip_members for delete using ((public.is_owner(trip_id) and user_id <> auth.uid()) or (user_id = auth.uid() and role <> 'owner'));

drop policy if exists "invites: owner read" on public.trip_invites;
create policy "invites: owner read" on public.trip_invites for select using (public.is_owner(trip_id));
drop policy if exists "invites: owner create" on public.trip_invites;
create policy "invites: owner create" on public.trip_invites for insert with check (public.is_owner(trip_id) and created_by = auth.uid());
drop policy if exists "invites: owner delete" on public.trip_invites;
create policy "invites: owner delete" on public.trip_invites for delete using (public.is_owner(trip_id));

drop policy if exists "records: members read" on public.records;
create policy "records: members read" on public.records for select using (public.is_member(trip_id));
-- 書き込みは push_record() 経由のみ（バージョン検査のため）

-- ===== RPC =====
create or replace function public.create_shared_trip(p_trip uuid, p_name text)
returns void language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then raise exception 'not authenticated'; end if;
  if exists(select 1 from trips where id = p_trip) then
    if not public.is_owner(p_trip) then raise exception 'trip already exists'; end if;
    return;
  end if;
  insert into trips(id, owner_id, name) values (p_trip, auth.uid(), left(coalesce(p_name, ''), 200));
  insert into trip_members(trip_id, user_id, role) values (p_trip, auth.uid(), 'owner');
end $$;

-- 楽観的排他制御つきの書き込み。base バージョンが一致しなければ現在の値を返す
create or replace function public.push_record(p_id uuid, p_trip uuid, p_kind text, p_data jsonb, p_deleted boolean, p_base bigint)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  cur public.records;
  new_rev bigint;
begin
  if not public.can_edit(p_trip) then raise exception 'permission denied'; end if;
  select * into cur from records where id = p_id for update;
  if not found then
    new_rev := nextval('records_rev_seq');
    insert into records(id, trip_id, kind, data, deleted, version, rev, updated_by, updated_at)
      values (p_id, p_trip, p_kind, p_data, p_deleted, 1, new_rev, auth.uid(), now());
    return jsonb_build_object('ok', true, 'version', 1, 'rev', new_rev);
  end if;
  if cur.trip_id <> p_trip or cur.kind <> p_kind then raise exception 'record mismatch'; end if;
  if cur.version <> p_base then
    return jsonb_build_object('ok', false, 'current', to_jsonb(cur));
  end if;
  new_rev := nextval('records_rev_seq');
  update records set data = p_data, deleted = p_deleted, version = cur.version + 1, rev = new_rev, updated_by = auth.uid(), updated_at = now()
    where id = p_id;
  if p_kind = 'trips' then update trips set name = left(coalesce(p_data->>'name', ''), 200) where id = p_trip; end if;
  return jsonb_build_object('ok', true, 'version', cur.version + 1, 'rev', new_rev);
end $$;

create or replace function public.accept_invite(p_token text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  inv public.trip_invites;
  my_email text;
begin
  if auth.uid() is null then raise exception 'not authenticated'; end if;
  select * into inv from trip_invites where token = p_token for update;
  if not found then raise exception 'invite not found'; end if;
  if inv.expires_at < now() then raise exception 'invite expired'; end if;
  if inv.accepted_by is not null and inv.accepted_by <> auth.uid() then raise exception 'invite already used'; end if;
  select email into my_email from auth.users where id = auth.uid();
  if inv.email is not null and lower(inv.email) <> lower(coalesce(my_email, '')) then raise exception 'invite is for another email'; end if;
  insert into trip_members(trip_id, user_id, role) values (inv.trip_id, auth.uid(), inv.role)
    on conflict (trip_id, user_id) do nothing;
  update trip_invites set accepted_by = auth.uid(), accepted_at = now() where token = p_token;
  return jsonb_build_object('trip_id', inv.trip_id, 'role', (select role from trip_members where trip_id = inv.trip_id and user_id = auth.uid()));
end $$;

-- メンバー一覧（表示名・メールつき。メールは同じ旅行のメンバーにのみ見える）
create or replace function public.trip_member_list(p_trip uuid)
returns table(user_id uuid, role text, display_name text, email text, joined_at timestamptz)
language sql stable security definer set search_path = public as $$
  select m.user_id, m.role, coalesce(p.display_name, ''), u.email::text, m.joined_at
  from trip_members m
  join auth.users u on u.id = m.user_id
  left join profiles p on p.id = m.user_id
  where m.trip_id = p_trip and public.is_member(p_trip)
  order by m.joined_at
$$;

revoke all on function public.push_record(uuid, uuid, text, jsonb, boolean, bigint) from public, anon;
grant execute on function public.push_record(uuid, uuid, text, jsonb, boolean, bigint) to authenticated;
revoke all on function public.create_shared_trip(uuid, text) from public, anon;
grant execute on function public.create_shared_trip(uuid, text) to authenticated;
revoke all on function public.accept_invite(text) from public, anon;
grant execute on function public.accept_invite(text) to authenticated;
revoke all on function public.trip_member_list(uuid) from public, anon;
grant execute on function public.trip_member_list(uuid) to authenticated;

-- ===== リアルタイム配信 =====
do $$ begin
  alter publication supabase_realtime add table public.records;
exception when duplicate_object then null; when undefined_object then null; end $$;

-- ===== ストレージ（添付ファイル） =====
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('trip-files', 'trip-files', false, 15728640, array['image/jpeg','image/png','image/webp','image/gif','image/heic','image/heif','application/pdf'])
on conflict (id) do nothing;

drop policy if exists "trip-files: members read" on storage.objects;
create policy "trip-files: members read" on storage.objects for select
  using (bucket_id = 'trip-files' and public.is_member(((storage.foldername(name))[1])::uuid));
drop policy if exists "trip-files: editors write" on storage.objects;
create policy "trip-files: editors write" on storage.objects for insert
  with check (bucket_id = 'trip-files' and public.can_edit(((storage.foldername(name))[1])::uuid));
drop policy if exists "trip-files: editors update" on storage.objects;
create policy "trip-files: editors update" on storage.objects for update
  using (bucket_id = 'trip-files' and public.can_edit(((storage.foldername(name))[1])::uuid));
