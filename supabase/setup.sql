-- =====================================================================
-- Quản lý đăng bài báo: cơ sở dữ liệu dùng chung trên Supabase
-- Cách dùng: Supabase → SQL Editor → New query → dán toàn bộ tệp này.
-- SỬA DÒNG CUỐI: thay email-cua-ban@example.com bằng email của bạn (người quản trị).
-- Chạy lại tệp này nhiều lần cũng không mất dữ liệu.
-- =====================================================================

-- Thành viên được phép xem và nhập dữ liệu. Chỉ email có trong bảng này mới thấy dữ liệu.
create table if not exists public.members (
  email      text primary key check (email = lower(email) and email like '%@%'),
  name       text not null default '',
  role       text not null default 'member',
  created_at timestamptz not null default now()
);

-- Dữ liệu bài báo và mục tiêu được MÃ HÓA ngay trong trình duyệt bằng mật khẩu nhóm
-- (AES-256-GCM). Supabase chỉ lưu chuỗi đã mã hóa ở cột payload, không đọc được nội dung.
create table if not exists public.paper_vault (
  id          integer primary key default 1 check (id = 1),
  salt        text not null check (length(salt) between 16 and 200),
  iterations  integer not null check (iterations >= 100000),
  wrapped_key text not null check (wrapped_key like 'v1.%' and length(wrapped_key) <= 1000),
  key_check   text not null check (key_check like 'v1.%' and length(key_check) <= 1000),
  updated_by  text not null default coalesce(lower(auth.jwt() ->> 'email'), ''),
  updated_at  timestamptz not null default now()
);

-- Vai trò: admin (toàn quyền), boss (như admin nhưng không xem chi nhân sự / nhận ròng, không cấp quyền admin),
-- member (chỉ xem và cập nhật bài được giao).
alter table public.members drop constraint if exists members_role_check;
alter table public.members add constraint members_role_check check (role in ('admin', 'boss', 'member'));

create table if not exists public.paper_articles (
  id         bigint generated always as identity primary key,
  payload    text not null check (payload like 'v1.%' and length(payload) <= 200000),
  created_by text not null default coalesce(lower(auth.jwt() ->> 'email'), ''),
  updated_by text not null default coalesce(lower(auth.jwt() ->> 'email'), ''),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
-- Email những người được giao bài (người tham gia + người phụ trách). Dùng để phân quyền,
-- nên để dạng thường; nội dung bài vẫn mã hóa.
alter table public.paper_articles add column if not exists assignees text[] not null default '{}';
create index if not exists paper_articles_assignees_idx on public.paper_articles using gin (assignees);

-- Chi trả cho từng người (chi nhân sự): mã hóa, CHỈ admin (không gồm boss) đọc/ghi.
create table if not exists public.paper_staffpay (
  article_id bigint primary key references public.paper_articles(id) on delete cascade,
  payload    text not null check (payload like 'v1.%' and length(payload) <= 50000),
  updated_by text not null default coalesce(lower(auth.jwt() ->> 'email'), ''),
  updated_at timestamptz not null default now()
);


-- Tài chính từng bài (phí nộp, thưởng, chi nhân sự, thuế): cũng mã hóa, và CHỈ QUẢN TRỊ đọc/ghi được.
create table if not exists public.paper_finance (
  article_id bigint primary key references public.paper_articles(id) on delete cascade,
  payload    text not null check (payload like 'v1.%' and length(payload) <= 50000),
  updated_by text not null default coalesce(lower(auth.jwt() ->> 'email'), ''),
  updated_at timestamptz not null default now()
);

create table if not exists public.paper_goals (
  month      text primary key check (month ~ '^\d{4}-(0[1-9]|1[0-2])$'),
  payload    text not null check (payload like 'v1.%' and length(payload) <= 20000),
  updated_by text not null default coalesce(lower(auth.jwt() ->> 'email'), ''),
  updated_at timestamptz not null default now()
);

-- Ai đang đăng nhập có phải thành viên / quản trị không.
create or replace function public.is_member() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.members where email = lower(auth.jwt() ->> 'email'));
$$;
-- is_admin(): quyền quản lý (admin hoặc boss). is_full_admin(): chỉ admin (chi nhân sự, cấp quyền admin).
create or replace function public.is_admin() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.members
                 where email = lower(auth.jwt() ->> 'email') and role in ('admin', 'boss'));
$$;
create or replace function public.is_full_admin() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.members
                 where email = lower(auth.jwt() ->> 'email') and role = 'admin');
$$;

-- Thành viên thường sửa được bài được giao nhưng không tự đổi danh sách người được giao.
create or replace function public.guard_assignees() returns trigger
language plpgsql set search_path = public as $$
begin
  if not public.is_admin() then
    if tg_op = 'UPDATE' then
      new.assignees := old.assignees;
    end if;
  end if;
  new.assignees := array(select distinct lower(btrim(x)) from unnest(new.assignees) x where btrim(x) like '%@%');
  return new;
end $$;
drop trigger if exists articles_assignees on public.paper_articles;
create trigger articles_assignees before insert or update on public.paper_articles
  for each row execute function public.guard_assignees();

-- Tự ghi người sửa và giờ sửa; không cho đổi người tạo.
create or replace function public.touch_row() returns trigger
language plpgsql set search_path = public as $$
begin
  new.updated_at := now();
  new.updated_by := coalesce(lower(auth.jwt() ->> 'email'), '');
  if tg_table_name = 'paper_articles' then
    if tg_op = 'UPDATE' then
      new.created_by := old.created_by;
      new.created_at := old.created_at;
    else
      new.created_by := new.updated_by;
      new.created_at := now();
    end if;
  end if;
  return new;
end $$;
drop trigger if exists articles_touch on public.paper_articles;
create trigger articles_touch before insert or update on public.paper_articles
  for each row execute function public.touch_row();
drop trigger if exists goals_touch on public.paper_goals;
create trigger goals_touch before insert or update on public.paper_goals
  for each row execute function public.touch_row();
drop trigger if exists staffpay_touch on public.paper_staffpay;
create trigger staffpay_touch before insert or update on public.paper_staffpay
  for each row execute function public.touch_row();
drop trigger if exists finance_touch on public.paper_finance;
create trigger finance_touch before insert or update on public.paper_finance
  for each row execute function public.touch_row();
drop trigger if exists vault_touch on public.paper_vault;
create trigger vault_touch before insert or update on public.paper_vault
  for each row execute function public.touch_row();

-- Không cho quản trị tự gỡ quyền của chính mình (tránh mất hết quản trị).
create or replace function public.guard_members() returns trigger
language plpgsql set search_path = public as $$
begin
  if old.email = lower(auth.jwt() ->> 'email')
     and (tg_op = 'DELETE' or new.role <> old.role or new.email <> old.email) then
    raise exception 'Không thể tự xóa hoặc tự đổi quyền của chính mình.';
  end if;
  -- Chỉ Quản trị (admin) sửa được tên thành viên; Boss thêm người mới kèm tên thì được.
  if tg_op = 'UPDATE' and new.name is distinct from old.name and not public.is_full_admin() then
    raise exception 'Chỉ Quản trị sửa được tên thành viên.';
  end if;
  return case when tg_op = 'DELETE' then old else new end;
end $$;
drop trigger if exists members_guard on public.members;
create trigger members_guard before update or delete on public.members
  for each row execute function public.guard_members();

-- Bảo mật theo dòng: chỉ thành viên đã đăng nhập mới đọc/ghi.
alter table public.members        enable row level security;
alter table public.paper_vault    enable row level security;
alter table public.paper_articles enable row level security;
alter table public.paper_goals    enable row level security;
alter table public.paper_finance  enable row level security;
alter table public.paper_staffpay enable row level security;

drop policy if exists members_read  on public.members;
drop policy if exists members_write on public.members;
create policy members_read  on public.members for select to authenticated using (public.is_member());
-- Boss quản lý được thành viên và boss, nhưng không tạo / sửa / gỡ admin.
create policy members_write on public.members for all    to authenticated
  using (public.is_full_admin() or (public.is_admin() and role <> 'admin'))
  with check (public.is_full_admin() or (public.is_admin() and role <> 'admin'));

-- Mật khẩu nhóm (khóa đã bọc): thành viên đọc được, chỉ quản trị tạo / đổi.
drop policy if exists vault_read  on public.paper_vault;
drop policy if exists vault_write on public.paper_vault;
create policy vault_read  on public.paper_vault for select to authenticated using (public.is_member());
create policy vault_write on public.paper_vault for all    to authenticated
  using (public.is_admin()) with check (public.is_admin());

-- Bài: quản lý (admin, boss) thấy và sửa mọi bài; thành viên chỉ thấy và cập nhật bài có email của mình.
drop policy if exists articles_all    on public.paper_articles;
drop policy if exists articles_read   on public.paper_articles;
drop policy if exists articles_insert on public.paper_articles;
drop policy if exists articles_update on public.paper_articles;
drop policy if exists articles_delete on public.paper_articles;
create policy articles_read on public.paper_articles for select to authenticated
  using (public.is_admin() or (public.is_member() and lower(auth.jwt() ->> 'email') = any (assignees)));
create policy articles_insert on public.paper_articles for insert to authenticated
  with check (public.is_admin());
create policy articles_update on public.paper_articles for update to authenticated
  using (public.is_admin() or (public.is_member() and lower(auth.jwt() ->> 'email') = any (assignees)))
  with check (public.is_admin() or public.is_member());
create policy articles_delete on public.paper_articles for delete to authenticated
  using (public.is_admin());

-- Mục tiêu tháng: thành viên xem, quản lý đặt.
drop policy if exists goals_all   on public.paper_goals;
drop policy if exists goals_read  on public.paper_goals;
drop policy if exists goals_write on public.paper_goals;
create policy goals_read  on public.paper_goals for select to authenticated using (public.is_member());
create policy goals_write on public.paper_goals for all    to authenticated
  using (public.is_admin()) with check (public.is_admin());

drop policy if exists staffpay_admin on public.paper_staffpay;
create policy staffpay_admin on public.paper_staffpay for all to authenticated
  using (public.is_full_admin()) with check (public.is_full_admin());

drop policy if exists finance_admin on public.paper_finance;
create policy finance_admin on public.paper_finance for all to authenticated
  using (public.is_admin()) with check (public.is_admin());

revoke all on public.members, public.paper_vault, public.paper_articles, public.paper_goals, public.paper_finance, public.paper_staffpay from anon;
grant select, insert, update, delete
  on public.members, public.paper_vault, public.paper_articles, public.paper_goals, public.paper_finance, public.paper_staffpay to authenticated;
revoke all on function public.is_member(), public.is_admin(), public.is_full_admin() from anon, public;
grant execute on function public.is_member(), public.is_admin(), public.is_full_admin() to authenticated;

-- Lời nhắc việc quản trị gửi cho người phụ trách. Nội dung mã hóa; người nhận chỉ thấy lời nhắc
-- gửi cho email của mình và chỉ đánh dấu được "đã xem".
create table if not exists public.paper_reminders (
  id         bigint generated always as identity primary key,
  to_email   text not null check (to_email = lower(to_email) and to_email like '%@%'),
  payload    text not null check (payload like 'v1.%' and length(payload) <= 20000),
  created_by text not null default coalesce(lower(auth.jwt() ->> 'email'), ''),
  created_at timestamptz not null default now(),
  seen_at    timestamptz
);
alter table public.paper_reminders enable row level security;
drop policy if exists reminders_read   on public.paper_reminders;
drop policy if exists reminders_insert on public.paper_reminders;
drop policy if exists reminders_seen   on public.paper_reminders;
drop policy if exists reminders_delete on public.paper_reminders;
create policy reminders_read on public.paper_reminders for select to authenticated
  using (public.is_admin() or (public.is_member() and to_email = lower(auth.jwt() ->> 'email')));
create policy reminders_insert on public.paper_reminders for insert to authenticated
  with check (public.is_admin());
create policy reminders_seen on public.paper_reminders for update to authenticated
  using (public.is_admin() or (public.is_member() and to_email = lower(auth.jwt() ->> 'email')))
  with check (public.is_admin() or (public.is_member() and to_email = lower(auth.jwt() ->> 'email')));
create policy reminders_delete on public.paper_reminders for delete to authenticated
  using (public.is_admin());
revoke all on public.paper_reminders from anon, authenticated;
grant select, insert, delete on public.paper_reminders to authenticated;
grant update (seen_at) on public.paper_reminders to authenticated;

-- Cho tab Quản trị: ai trong danh sách đã tạo tài khoản / đăng nhập (chỉ quản trị xem được).
create or replace function public.member_status()
returns table (email text, joined boolean, last_sign_in_at timestamptz)
language sql stable security definer set search_path = public, auth as $$
  select m.email,
         (u.id is not null and u.email_confirmed_at is not null) as joined,
         u.last_sign_in_at
  from public.members m
  left join auth.users u on lower(u.email) = m.email
  where public.is_admin();
$$;
revoke all on function public.member_status() from anon, public;
grant execute on function public.member_status() to authenticated;

-- =====================================================================
-- Bản thảo, revision và gửi duyệt
-- File được MÃ HÓA trong trình duyệt bằng mật khẩu nhóm rồi mới tải lên kho "paper-files".
-- Thành viên chỉ đọc / tải lên file của bài được giao; quản lý (admin, boss) thấy hết;
-- chỉ admin xóa được file.
-- =====================================================================

-- Ai đang đăng nhập có được làm việc với bài này không.
create or replace function public.can_see_article(aid bigint) returns boolean
language sql stable security definer set search_path = public as $$
  select public.is_admin() or exists (
    select 1 from public.paper_articles a
    where a.id = aid and public.is_member() and lower(auth.jwt() ->> 'email') = any (a.assignees));
$$;
-- Đường dẫn file trong kho: "<mã bài>/<mã file>". Trả về mã bài, hoặc null nếu sai dạng.
create or replace function public.file_article(path text) returns bigint
language sql immutable set search_path = public as $$
  select case when path ~ '^[0-9]{1,18}/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
              then split_part(path, '/', 1)::bigint end;
$$;

create table if not exists public.paper_files (
  id          uuid primary key,
  article_id  bigint not null references public.paper_articles(id) on delete cascade,
  round       integer not null default 0 check (round between 0 and 20),
  kind        text not null check (kind in ('draft', 'submission', 'reviewer', 'revision', 'response', 'decision', 'other')),
  version     integer not null default 0,
  size        bigint not null check (size between 0 and 60000000),
  payload     text not null check (payload like 'v1.%' and length(payload) <= 6000),
  uploaded_by text not null default coalesce(lower(auth.jwt() ->> 'email'), ''),
  created_at  timestamptz not null default now()
);
create index if not exists paper_files_article_idx on public.paper_files (article_id);

-- Số phiên bản tự tăng trong từng bài (v1, v2, ...), ghi người tải và giờ tải.
create or replace function public.files_stamp() returns trigger
language plpgsql set search_path = public as $$
begin
  perform pg_advisory_xact_lock(new.article_id);
  new.version := coalesce((select max(version) from public.paper_files where article_id = new.article_id), 0) + 1;
  new.uploaded_by := coalesce(lower(auth.jwt() ->> 'email'), '');
  new.created_at := now();
  return new;
end $$;
drop trigger if exists files_stamp on public.paper_files;
create trigger files_stamp before insert on public.paper_files
  for each row execute function public.files_stamp();

-- Gửi duyệt: người viết gửi một hoặc vài phiên bản; quản lý duyệt nộp hoặc yêu cầu sửa.
create table if not exists public.paper_reviews (
  id               bigint generated always as identity primary key,
  article_id       bigint not null references public.paper_articles(id) on delete cascade,
  round            integer not null default 0 check (round between 0 and 20),
  file_ids         uuid[] not null default '{}',
  status           text not null default 'pending' check (status in ('pending', 'approved', 'changes', 'cancelled')),
  request_payload  text not null check (request_payload like 'v1.%' and length(request_payload) <= 20000),
  decision_payload text check (decision_payload is null or (decision_payload like 'v1.%' and length(decision_payload) <= 20000)),
  requested_by     text not null default coalesce(lower(auth.jwt() ->> 'email'), ''),
  requested_at     timestamptz not null default now(),
  decided_by       text,
  decided_at       timestamptz
);
create index if not exists paper_reviews_article_idx on public.paper_reviews (article_id);

-- Người gửi chỉ tạo yêu cầu đang chờ và tự rút lại được; quyết định chỉ quản lý ghi.
create or replace function public.guard_reviews() returns trigger
language plpgsql set search_path = public as $$
declare me text := coalesce(lower(auth.jwt() ->> 'email'), '');
begin
  if tg_op = 'INSERT' then
    new.status := 'pending';
    new.requested_by := me;
    new.requested_at := now();
    new.decision_payload := null;
    new.decided_by := null;
    new.decided_at := null;
    return new;
  end if;
  if new.article_id <> old.article_id or new.round <> old.round or new.file_ids <> old.file_ids
     or new.request_payload <> old.request_payload or new.requested_by <> old.requested_by
     or new.requested_at <> old.requested_at then
    raise exception 'Không sửa được nội dung yêu cầu duyệt đã gửi.';
  end if;
  if public.is_admin() then
    if new.status <> old.status or new.decision_payload is distinct from old.decision_payload then
      new.decided_by := me;
      new.decided_at := now();
    end if;
    return new;
  end if;
  if old.requested_by = me and old.status = 'pending' and new.status = 'cancelled'
     and new.decision_payload is not distinct from old.decision_payload then
    new.decided_by := me;
    new.decided_at := now();
    return new;
  end if;
  raise exception 'Chỉ Quản trị hoặc Boss duyệt được bài.';
end $$;
drop trigger if exists reviews_guard on public.paper_reviews;
create trigger reviews_guard before insert or update on public.paper_reviews
  for each row execute function public.guard_reviews();

alter table public.paper_files   enable row level security;
alter table public.paper_reviews enable row level security;
drop policy if exists files_read   on public.paper_files;
drop policy if exists files_insert on public.paper_files;
drop policy if exists files_delete on public.paper_files;
create policy files_read   on public.paper_files for select to authenticated using (public.can_see_article(article_id));
create policy files_insert on public.paper_files for insert to authenticated with check (public.can_see_article(article_id));
create policy files_delete on public.paper_files for delete to authenticated using (public.is_full_admin());
drop policy if exists reviews_read   on public.paper_reviews;
drop policy if exists reviews_insert on public.paper_reviews;
drop policy if exists reviews_update on public.paper_reviews;
drop policy if exists reviews_delete on public.paper_reviews;
create policy reviews_read   on public.paper_reviews for select to authenticated using (public.can_see_article(article_id));
create policy reviews_insert on public.paper_reviews for insert to authenticated with check (public.can_see_article(article_id));
create policy reviews_update on public.paper_reviews for update to authenticated
  using (public.can_see_article(article_id)) with check (public.can_see_article(article_id));
create policy reviews_delete on public.paper_reviews for delete to authenticated using (public.is_full_admin());
revoke all on public.paper_files, public.paper_reviews from anon, authenticated;
grant select, insert, delete on public.paper_files to authenticated;
grant select, insert, update, delete on public.paper_reviews to authenticated;
revoke all on function public.can_see_article(bigint) from anon, public;
grant execute on function public.can_see_article(bigint), public.file_article(text) to authenticated;

-- Kho file riêng tư "paper-files", mỗi file tối đa 50 MB (giới hạn gói miễn phí của Supabase).
insert into storage.buckets (id, name, public, file_size_limit)
values ('paper-files', 'paper-files', false, 52428800)
on conflict (id) do update set public = false, file_size_limit = 52428800;
drop policy if exists paper_files_read   on storage.objects;
drop policy if exists paper_files_insert on storage.objects;
drop policy if exists paper_files_delete on storage.objects;
create policy paper_files_read on storage.objects for select to authenticated
  using (bucket_id = 'paper-files' and public.can_see_article(public.file_article(name)));
create policy paper_files_insert on storage.objects for insert to authenticated
  with check (bucket_id = 'paper-files' and public.can_see_article(public.file_article(name)));
create policy paper_files_delete on storage.objects for delete to authenticated
  using (bucket_id = 'paper-files' and public.is_full_admin());

-- Người quản trị đầu tiên. SỬA EMAIL Ở ĐÂY rồi mới chạy lần đầu.
-- Khi nhóm đã có quản trị, dòng này không làm gì, nên chạy lại cả tệp để cập nhật là an toàn.
insert into public.members (email, name, role)
select lower('email-cua-ban@example.com'), 'Quản trị', 'admin'
where not exists (select 1 from public.members where role = 'admin')
on conflict (email) do nothing;
