-- =============================================================
--  ONE STEP DAILY (1stepdaily.com) — Supabase setup
--  Paste this whole file into Supabase → SQL Editor → Run.
--  Safe to run more than once.
--  Every table and bucket starts with "osd", so it can live in
--  the same Supabase project as IN & OUT Pilates without mixing.
-- =============================================================

-- ---------- Owners (who may post verses and remove things) ----------
create table if not exists public.osd_owners (
  email text primary key
);
insert into public.osd_owners (email) values
  ('onestepdaily108@gmail.com'),
  ('inandoutpilates@gmail.com'),
  ('eunamiller1203@gmail.com')
on conflict do nothing;
alter table public.osd_owners enable row level security;
revoke all on public.osd_owners from anon, authenticated;

create or replace function public.osd_is_owner()
returns boolean
language sql stable security definer set search_path = public
as $$
  select exists (
    select 1 from public.osd_owners
    where lower(email) = lower(coalesce(auth.jwt() ->> 'email', ''))
  );
$$;
grant execute on function public.osd_is_owner() to anon, authenticated;

-- ---------- Members ----------
create table if not exists public.osd_members (
  id bigint generated always as identity primary key,
  name text not null unique check (char_length(trim(name)) between 1 and 40),
  note text check (note is null or char_length(note) <= 80),
  plan text not null default 'official' check (plan in ('official','own')),
  is_youth boolean not null default false,
  age int check (age is null or age between 5 and 120),
  email text check (email is null or char_length(email) <= 80),
  parent_name text check (parent_name is null or char_length(parent_name) <= 60),
  parent_contact text check (parent_contact is null or char_length(parent_contact) <= 80),
  parent_consent boolean not null default false,
  created_at timestamptz not null default now()
);
alter table public.osd_members enable row level security;
-- Public sees only name / note / plan / youth badge. Ages, emails and
-- parent details are visible to the owner only.
revoke all on public.osd_members from anon, authenticated;
grant select (id, name, note, plan, is_youth, created_at) on public.osd_members to anon;
grant select on public.osd_members to authenticated;
grant insert (name, note, plan, is_youth, age, email, parent_name, parent_contact, parent_consent)
  on public.osd_members to anon, authenticated;
grant update, delete on public.osd_members to authenticated;

drop policy if exists osd_members_read on public.osd_members;
create policy osd_members_read on public.osd_members for select to anon using (true);
drop policy if exists osd_members_read_owner on public.osd_members;
create policy osd_members_read_owner on public.osd_members for select to authenticated using (public.osd_is_owner());
drop policy if exists osd_members_join on public.osd_members;
create policy osd_members_join on public.osd_members for insert to anon, authenticated
  with check (not is_youth or parent_consent);
drop policy if exists osd_members_owner_edit on public.osd_members;
create policy osd_members_owner_edit on public.osd_members for update to authenticated using (public.osd_is_owner());
drop policy if exists osd_members_owner_del on public.osd_members;
create policy osd_members_owner_del on public.osd_members for delete to authenticated using (public.osd_is_owner());

-- ---------- Check-ins (one per person per day) ----------
create table if not exists public.osd_checkins (
  id bigint generated always as identity primary key,
  name text not null references public.osd_members(name) on update cascade on delete cascade,
  day date not null,
  created_at timestamptz not null default now(),
  unique (name, day)
);
alter table public.osd_checkins enable row level security;
revoke all on public.osd_checkins from anon, authenticated;
grant select on public.osd_checkins to anon, authenticated;
grant insert (name, day) on public.osd_checkins to anon, authenticated;
grant delete on public.osd_checkins to authenticated;
drop policy if exists osd_checkins_read on public.osd_checkins;
create policy osd_checkins_read on public.osd_checkins for select using (true);
drop policy if exists osd_checkins_add on public.osd_checkins;
create policy osd_checkins_add on public.osd_checkins for insert to anon, authenticated
  with check (day between current_date - 2 and current_date + 2);
drop policy if exists osd_checkins_owner_del on public.osd_checkins;
create policy osd_checkins_owner_del on public.osd_checkins for delete to authenticated using (public.osd_is_owner());

-- ---------- Recordings ----------
create table if not exists public.osd_recordings (
  id bigint generated always as identity primary key,
  name text not null references public.osd_members(name) on update cascade on delete cascade,
  chapter text not null check (char_length(chapter) between 1 and 40),
  day date not null,
  path text,            -- file in the osd-media bucket
  url text,             -- or a fixed URL (older files moved from the Claude site)
  mime text,
  size bigint not null default 0,
  removed boolean not null default false,
  created_at timestamptz not null default now()
);
alter table public.osd_recordings enable row level security;
revoke all on public.osd_recordings from anon, authenticated;
grant select on public.osd_recordings to anon, authenticated;
grant insert (name, chapter, day, path, mime, size) on public.osd_recordings to anon, authenticated;
grant update, delete on public.osd_recordings to authenticated;
drop policy if exists osd_rec_read on public.osd_recordings;
create policy osd_rec_read on public.osd_recordings for select using (true);
drop policy if exists osd_rec_add on public.osd_recordings;
create policy osd_rec_add on public.osd_recordings for insert to anon, authenticated
  with check (path like 'recordings/%' and day between current_date - 2 and current_date + 2);
drop policy if exists osd_rec_owner_upd on public.osd_recordings;
create policy osd_rec_owner_upd on public.osd_recordings for update to authenticated using (public.osd_is_owner());
drop policy if exists osd_rec_owner_del on public.osd_recordings;
create policy osd_rec_owner_del on public.osd_recordings for delete to authenticated using (public.osd_is_owner());

-- ---------- Verse of the day (owner posts) ----------
create table if not exists public.osd_verses (
  id bigint generated always as identity primary key,
  ref text not null check (char_length(ref) between 1 and 80),
  body text check (body is null or char_length(body) <= 1200),
  day date not null,
  path text,
  url text,
  size bigint not null default 0,
  removed boolean not null default false,
  created_at timestamptz not null default now()
);
alter table public.osd_verses enable row level security;
revoke all on public.osd_verses from anon, authenticated;
grant select on public.osd_verses to anon, authenticated;
grant insert, update, delete on public.osd_verses to authenticated;
drop policy if exists osd_verses_read on public.osd_verses;
create policy osd_verses_read on public.osd_verses for select using (true);
drop policy if exists osd_verses_owner_all on public.osd_verses;
create policy osd_verses_owner_all on public.osd_verses for all to authenticated
  using (public.osd_is_owner()) with check (public.osd_is_owner());

-- ---------- Members' gallery ----------
create table if not exists public.osd_gallery (
  id bigint generated always as identity primary key,
  name text not null references public.osd_members(name) on update cascade on delete cascade,
  ref text not null check (char_length(ref) between 1 and 60),
  note text check (note is null or char_length(note) <= 200),
  day date not null,
  path text,
  url text,
  size bigint not null default 0,
  removed boolean not null default false,
  created_at timestamptz not null default now()
);
alter table public.osd_gallery enable row level security;
revoke all on public.osd_gallery from anon, authenticated;
grant select on public.osd_gallery to anon, authenticated;
grant insert (name, ref, note, day, path, size) on public.osd_gallery to anon, authenticated;
grant update, delete on public.osd_gallery to authenticated;
drop policy if exists osd_gallery_read on public.osd_gallery;
create policy osd_gallery_read on public.osd_gallery for select using (true);
drop policy if exists osd_gallery_add on public.osd_gallery;
create policy osd_gallery_add on public.osd_gallery for insert to anon, authenticated
  with check (path like 'gallery/%' and day between current_date - 2 and current_date + 2);
drop policy if exists osd_gallery_owner_upd on public.osd_gallery;
create policy osd_gallery_owner_upd on public.osd_gallery for update to authenticated using (public.osd_is_owner());
drop policy if exists osd_gallery_owner_del on public.osd_gallery;
create policy osd_gallery_owner_del on public.osd_gallery for delete to authenticated using (public.osd_is_owner());

-- ---------- File storage (one public bucket, 50 MB per file) ----------
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('osd-media', 'osd-media', true, 52428800,
        array['audio/*','video/*','image/*','application/octet-stream'])
on conflict (id) do update set public = true, file_size_limit = 52428800,
        allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists osd_media_member_upload on storage.objects;
create policy osd_media_member_upload on storage.objects for insert to anon, authenticated
  with check (bucket_id = 'osd-media' and (storage.foldername(name))[1] in ('recordings','gallery'));
drop policy if exists osd_media_owner_upload on storage.objects;
create policy osd_media_owner_upload on storage.objects for insert to authenticated
  with check (bucket_id = 'osd-media' and public.osd_is_owner());
drop policy if exists osd_media_owner_select on storage.objects;
create policy osd_media_owner_select on storage.objects for select to authenticated
  using (bucket_id = 'osd-media' and public.osd_is_owner());
drop policy if exists osd_media_owner_delete on storage.objects;
create policy osd_media_owner_delete on storage.objects for delete to authenticated
  using (bucket_id = 'osd-media' and public.osd_is_owner());

-- =============================================================
--  Move-over data from the Claude site (as of Dec 3, 2026).
--  Runs only when the members table is still empty.
-- =============================================================
do $$
begin
  if exists (select 1 from public.osd_members) then
    return;
  end if;

  insert into public.osd_members (name, note, plan, created_at) values
    ('Euna',  'Psalm', 'official', '2026-10-11T14:55:00Z'),
    ('Naomi', 'micah', 'official', '2026-11-28T19:10:27Z');

  insert into public.osd_checkins (name, day) values
    ('Euna','2026-10-11'),('Euna','2026-10-14'),('Euna','2026-10-15'),('Euna','2026-11-11'),
    ('Euna','2026-11-13'),('Euna','2026-11-15'),('Euna','2026-11-17'),('Euna','2026-11-20'),
    ('Euna','2026-11-21'),('Euna','2026-11-24'),('Euna','2026-11-25'),('Euna','2026-11-26'),
    ('Euna','2026-11-27'),('Euna','2026-11-28'),('Euna','2026-11-30'),('Euna','2026-12-01'),
    ('Euna','2026-12-02'),('Euna','2026-12-03');

  insert into public.osd_recordings (name, chapter, day, url, mime, size, removed, created_at) values
    ('Euna','Galatians 6','2026-10-11',null,'video/mp4',1503198,true,'2026-10-11T14:55:00Z'),
    ('Euna','Ephesians 3','2026-10-14',null,'video/mp4',1654940,true,'2026-10-14T11:33:00Z'),
    ('Euna','Ephesians 4','2026-10-15',null,'video/mp4',2593044,true,'2026-10-15T15:03:00Z'),
    ('Euna','2Timothy 3','2026-11-11',null,'video/mp4',1439785,true,'2026-11-11T16:10:40Z'),
    ('Euna','Titus #1','2026-11-13',null,'video/mp4',1522343,true,'2026-11-13T12:24:16Z'),
    ('Euna','Titus 3','2026-11-15',null,'video/mp4',1282111,true,'2026-11-15T14:12:07Z'),
    ('Euna','Psalm 1/2','2026-11-17',null,'video/mp4',1265543,true,'2026-11-17T15:41:00Z'),
    ('Euna','Psalm7','2026-11-20',null,'video/mp4',1348963,true,'2026-11-20T11:58:01Z'),
    ('Euna','Psalm 8,9','2026-11-21',null,'video/mp4',2211808,true,'2026-11-21T11:33:58Z'),
    ('Euna','Psalm 13,14','2026-11-24',null,'video/mp4',1069751,true,'2026-11-24T12:45:30Z'),
    ('Euna','Psalm 15,16','2026-11-25',null,'video/mp4',1202423,true,'2026-11-25T12:16:36Z'),
    ('Euna','Psalm17','2026-11-26',null,'video/mp4',1188102,true,'2026-11-26T13:01:11Z'),
    ('Euna','Psalm 18:1-25','2026-11-27',null,'video/mp4',2006603,true,'2026-11-27T11:41:22Z'),
    ('Euna','Psalm 18:25-50','2026-11-28',null,'video/mp4',1766701,true,'2026-11-28T11:47:26Z'),
    ('Euna','Psalm20,21','2026-11-30','/legacy/rec/euna-2026-11-30.mp4','video/mp4',1618078,false,'2026-11-30T11:55:54Z'),
    ('Euna','Psalm 22','2026-12-01','/legacy/rec/euna-2026-12-01.mp4','video/mp4',2242260,false,'2026-12-01T12:10:36Z'),
    ('Euna','Psalm 23,24','2026-12-02','/legacy/rec/euna-2026-12-02.mp4','video/mp4',1203609,false,'2026-12-02T11:44:12Z'),
    ('Euna','Psalm 25','2026-12-03','/legacy/rec/euna-2026-12-03.mp4','video/mp4',1483761,false,'2026-12-03T11:34:33Z');

  insert into public.osd_verses (ref, body, day, url, removed, created_at) values
    ('Revelation 3:20 · 요한계시록 3:20', E'볼지어다 내가 문 밖에 서서 두드리노니 누구든지 내 음성을 듣고 문을 열면 내가 그에게로 들어가 그와 더불어 먹고 그는 나와 더불어 먹으리라\n\nBehold, I stand at the door and knock. If anyone hears my voice and opens the door, I will come in to him and eat with him, and he with me.', '2026-10-10', null, true, '2026-10-10T22:35:00Z'),
    ('Isaiah 43:19 · 이사야 43:19', E'Behold, I am doing a new thing; now it springs forth, do you not perceive it? I will make a way in the wilderness and rivers in the desert.\n\n보라 내가 새 일을 행하리니 이제 나타낼 것이라 너희가 그것을 알지 못하겠느냐 반드시 내가 광야에 길을 사막에 강을 내리니', '2026-10-11', null, true, '2026-10-11T14:49:00Z'),
    ('Psalm 32:8 · 시편 32:8', E'내가 네 갈 길을 가르쳐 보이고 너를 주목하여 훈계하리로다\n\nI will instruct you and teach you in the way you should go; I will counsel you with my eye upon you.', '2026-10-14', null, true, '2026-10-14T11:32:00Z'),
    ('Ephesians 4:32 · 에베소서 4:32', E'Be kind to one another, tenderhearted, forgiving one another, as God in Christ forgave you.\n\n서로 친절하게 하며 불쌍히 여기며 서로 용서하기를 하나님이 그리스도 안에서 너희를 용서하심과 같이 하라', '2026-10-15', null, true, '2026-10-15T15:02:00Z'),
    ('1Samuel 3:10', 'And the Lord came and stood, Calling as other time, “ Samuel!Samuel!”, And Samuel said, “ Speak, for your servant hears.', '2026-11-11', null, true, '2026-11-11T16:14:20Z'),
    ('Job 1:21', '', '2026-11-16', null, true, '2026-11-16T11:43:21Z'),
    ('Psalm 1:1', 'Blessed is the man who walks not in the counsel of the wicked, nor stands in the way of sinners, nor sits in the seat of scoffers.', '2026-11-17', null, true, '2026-11-17T15:36:51Z'),
    ('Genesis17:7', 'And I will establish my covenant between me and you and your offspring after you throughout their generations for an everlasting covenant to be God to you and to your offspring after you.', '2026-11-20', null, true, '2026-11-20T11:59:29Z'),
    ('Psalm 9:1', 'I give thanks to the LORD with my whole heart; I will recount all of your wonderful deeds.', '2026-11-21', null, true, '2026-11-21T12:00:32Z'),
    ('Hebrews 13:8', E'Jesus Christ is the same yesterday and today and forever.\n\n예수 그리스도는 어제나 오늘이나 영원토록 동일하시니라', '2026-11-24', null, true, '2026-11-24T11:41:42Z'),
    ('1 John 2:16-17', 'for all that is in the world-The desires of the flesh and the desires of the eyes and pride of life-Is not from the Father but is from the world. And the world is passing away along with its desires, but whoever does the will of God abides forever.', '2026-11-25', null, true, '2026-11-25T12:12:19Z'),
    ('Proverbs 16:17', 'The highway of the upright turns aside from evil; whoever guards his way preserves his life.', '2026-11-26', null, true, '2026-11-26T12:57:45Z'),
    ('John 14:6', E'Jesus just said to him, “I am the way, and the truth, and the life.\nNo one comes to the Father except through me.', '2026-11-27', null, true, '2026-11-27T12:07:11Z'),
    ('Mark 10: 15-16', E'Truly, I say to you, whoever does not receive the kingdom of God like a child shall not enter it.” \nAnd he took them in his arms and blessed them, laying his hands on them.\n\n내가 진실로 너희에게 이르노니\n누구든지 하나님의 나라를 린아 이와같이 받 들지 않는 자는 결단코 그곳에 들어가지 못 하리라 하시고\n그 어린 아이들을 안고 그들 위해 안수하시고 축복 하시니라\n마가복음 10장15-16절', '2026-11-28', null, true, '2026-11-28T11:26:29Z'),
    ('Psalm 시편 19:14', E'Let the words of my mouth and the medication of my heart be acceptable in your site, O LORD, my rock and my redeemer. \n\n나의 반석이시요 나의 구속자이신 여호와여, 내 입의 말과 내 마음의 묵상이 주님 앞에 열납되기를 원하나이다.', '2026-11-29', '/legacy/verses/2026-11-29.jpg', false, '2026-11-29T11:50:42Z'),
    ('Leviticus 레위기 9:23', E'And Moses and Aaron Went into the tent of meeting, And when they came out, they blessed the people, and the glory of the LORD appeared to all the people\n\n모세와 아론이 회막에 들어갔다가 나와서 백성에게 축복하매 여호와의 영광이 온 백성에게 나타나며', '2026-11-30', '/legacy/verses/2026-11-30.jpg', false, '2026-11-30T11:37:04Z'),
    ('Acts 사도행전 16:30-31', E'그들을 데리고 나가 이르되 선생들이여 내가 어떻게 하여야 구원을 받으리이까 하거늘 이르되 주 예수를 믿으라 그리하면 너와 네 집이 구원을 받으리라 하고\n\nThen he brought them out and said, “Sirs, what must I do to be saved?” And they said, “believe in the Lord Jesus, and you will be saved, you and your household.”', '2026-12-01', '/legacy/verses/2026-12-01.jpg', false, '2026-12-01T12:03:33Z'),
    ('Psalm 시편 23:4', E'Even though I walk through the valley of the shadow of death, I will fear no evil, for You are with me; Your rod and your staff, THEY COMFORT ME\n\n내가 사망의 음침한 골짜기로 다닐지라도 해를 두려워 하지 않을 것은 주께서 나와 함께 하심이라 주의 지팡이와 막대기가 나를 안위하시나이다', '2026-12-02', '/legacy/verses/2026-12-02.jpg', false, '2026-12-02T11:39:19Z'),
    ('Galatians 갈라디아서 2:20', E'내가 그리스도와 함께 십자가에 못 박혔나니 그런즉 이제는 내가 사는 것이 아니요\n오직 내 안에 그리스도께서 사시는 것이라이제 내가 육체 가운데 사는 것은 나를 사랑하사 나를 위하여 자기 자신을 버리신 하나님의 아들을 믿는 믿음 안에서 사는 것이라\n\nI have been crucified with Christ. It is no longer I who live, but Christ who lives in me. And the life I now live in the flesh, I live by faith in the son of God, who loved me and gave himself for me.', '2026-12-03', '/legacy/verses/2026-12-03.jpg', false, '2026-12-03T11:30:22Z');

  insert into public.osd_gallery (name, ref, note, day, url, removed, created_at) values
    ('Naomi','Micah 4:5','Micah 4:5','2026-11-29','/legacy/gallery/naomi-2026-11-29.jpg',false,'2026-11-30T03:04:44Z'),
    ('Naomi','Micah6:1','','2026-11-30','/legacy/gallery/naomi-2026-11-30.jpg',false,'2026-11-30T12:49:45Z'),
    ('Naomi','Luke 3:21','','2026-12-03','/legacy/gallery/naomi-2026-12-03.jpg',false,'2026-12-03T13:21:14Z');
end $$;
