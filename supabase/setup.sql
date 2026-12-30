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

-- Người quản trị đầu tiên. SỬA EMAIL Ở ĐÂY rồi mới chạy lần đầu.
-- Khi nhóm đã có quản trị, dòng này không làm gì, nên chạy lại cả tệp để cập nhật là an toàn.
insert into public.members (email, name, role)
select lower('email-cua-ban@example.com'), 'Quản trị', 'admin'
where not exists (select 1 from public.members where role = 'admin')
on conflict (email) do nothing;
