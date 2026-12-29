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
  role       text not null default 'member' check (role in ('admin', 'member')),
  created_at timestamptz not null default now()
);

create table if not exists public.articles (
  id             bigint generated always as identity primary key,
  title          text not null check (length(btrim(title)) between 1 and 500),
  product_type   text not null default '' check (length(product_type) <= 200),
  journal_name   text not null default '' check (length(journal_name) <= 300),
  journal_url    text not null default '' check (length(journal_url) <= 1000),
  status         text not null default 'dang_viet'
                 check (status in ('dang_viet','da_nop','phan_bien','sua_bai','chap_nhan','da_dang','tu_choi')),
  goal_month     text not null check (goal_month ~ '^\d{4}-(0[1-9]|1[0-2])$'),
  start_date     date,
  submit_date    date,
  info           text not null default '' check (length(info) <= 5000),
  submission_fee bigint not null default 0 check (submission_fee between 0 and 10000000000000),
  bonus_amount   bigint not null default 0 check (bonus_amount between 0 and 10000000000000),
  participants   jsonb not null default '[]'::jsonb check (jsonb_typeof(participants) = 'array'),
  created_by     text not null default coalesce(lower(auth.jwt() ->> 'email'), ''),
  updated_by     text not null default coalesce(lower(auth.jwt() ->> 'email'), ''),
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now(),
  check (submit_date is null or start_date is null or submit_date >= start_date)
);
create index if not exists articles_goal_month_idx on public.articles (goal_month);

create table if not exists public.goals (
  month        text primary key check (month ~ '^\d{4}-(0[1-9]|1[0-2])$'),
  target_count integer not null default 0 check (target_count between 0 and 100000),
  note         text not null default '' check (length(note) <= 500),
  updated_by   text not null default coalesce(lower(auth.jwt() ->> 'email'), ''),
  updated_at   timestamptz not null default now()
);

-- Ai đang đăng nhập có phải thành viên / quản trị không.
create or replace function public.is_member() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.members where email = lower(auth.jwt() ->> 'email'));
$$;
create or replace function public.is_admin() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.members
                 where email = lower(auth.jwt() ->> 'email') and role = 'admin');
$$;

-- Tự ghi người sửa và giờ sửa; không cho đổi người tạo.
create or replace function public.touch_row() returns trigger
language plpgsql set search_path = public as $$
begin
  new.updated_at := now();
  new.updated_by := coalesce(lower(auth.jwt() ->> 'email'), '');
  if tg_table_name = 'articles' then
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
drop trigger if exists articles_touch on public.articles;
create trigger articles_touch before insert or update on public.articles
  for each row execute function public.touch_row();
drop trigger if exists goals_touch on public.goals;
create trigger goals_touch before insert or update on public.goals
  for each row execute function public.touch_row();

-- Không cho quản trị tự gỡ quyền của chính mình (tránh mất hết quản trị).
create or replace function public.guard_members() returns trigger
language plpgsql set search_path = public as $$
begin
  if old.email = lower(auth.jwt() ->> 'email')
     and (tg_op = 'DELETE' or new.role <> 'admin' or new.email <> old.email) then
    raise exception 'Không thể tự xóa hoặc tự hạ quyền quản trị của chính mình.';
  end if;
  return case when tg_op = 'DELETE' then old else new end;
end $$;
drop trigger if exists members_guard on public.members;
create trigger members_guard before update or delete on public.members
  for each row execute function public.guard_members();

-- Bảo mật theo dòng: chỉ thành viên đã đăng nhập mới đọc/ghi.
alter table public.members  enable row level security;
alter table public.articles enable row level security;
alter table public.goals    enable row level security;

drop policy if exists members_read  on public.members;
drop policy if exists members_write on public.members;
create policy members_read  on public.members for select to authenticated using (public.is_member());
create policy members_write on public.members for all    to authenticated
  using (public.is_admin()) with check (public.is_admin());

drop policy if exists articles_all on public.articles;
create policy articles_all on public.articles for all to authenticated
  using (public.is_member()) with check (public.is_member());

drop policy if exists goals_all on public.goals;
create policy goals_all on public.goals for all to authenticated
  using (public.is_member()) with check (public.is_member());

revoke all on public.members, public.articles, public.goals from anon;
grant select, insert, update, delete on public.members, public.articles, public.goals to authenticated;
revoke all on function public.is_member(), public.is_admin() from anon, public;
grant execute on function public.is_member(), public.is_admin() to authenticated;

-- Người quản trị đầu tiên. SỬA EMAIL Ở ĐÂY rồi mới chạy.
insert into public.members (email, name, role)
values (lower('email-cua-ban@example.com'), 'Quản trị', 'admin')
on conflict (email) do update set role = 'admin';
