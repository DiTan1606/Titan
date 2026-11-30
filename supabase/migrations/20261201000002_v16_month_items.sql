-- Titan v1.6.15 · Khoản cố định và ngân sách danh mục thuộc về từng tháng.
-- Trước đây hai bảng này dùng chung mọi tháng → sửa kế hoạch tháng mới làm đổi luôn tháng cũ (kể cả tháng đã chốt).
-- Tháng mới lấy lại mục của tháng trước bằng cách chép sang (app làm), không dùng chung dòng.

-- Ngày 1 của tháng hiện tại theo giờ Việt Nam (mặc định cho bản app cũ chưa gửi tháng)
create or replace function public.vn_month_start() returns date
language sql stable set search_path = '' as $$
  select date_trunc('month', now() at time zone 'Asia/Ho_Chi_Minh')::date
$$;

-- Dữ liệu đang có thuộc về tháng gần nhất đã lập kế hoạch (chưa lập thì tháng hiện tại)
alter table public.recurring_items add column month date;
update public.recurring_items r
   set month = coalesce((select max(m.month) from public.month_plans m where m.user_id = r.user_id), public.vn_month_start());
alter table public.recurring_items
  alter column month set not null,
  alter column month set default public.vn_month_start(),
  add constraint recurring_items_month_first check (extract(day from month) = 1);
create index recurring_items_user_month_idx on public.recurring_items (user_id, month);

alter table public.category_budgets add column month date;
update public.category_budgets b
   set month = coalesce((select max(m.month) from public.month_plans m where m.user_id = b.user_id), public.vn_month_start());
alter table public.category_budgets
  alter column month set not null,
  alter column month set default public.vn_month_start(),
  add constraint category_budgets_month_first check (extract(day from month) = 1),
  drop constraint category_budgets_pkey,
  add primary key (user_id, month, category_id);

-- Tháng đã chốt (đã xem Tổng kết) thì khoản cố định / ngân sách của tháng đó không sửa được nữa
create or replace function public.guard_locked_month() returns trigger
language plpgsql set search_path = '' as $$
declare
  m date := case when tg_op = 'DELETE' then old.month else new.month end;
  u uuid := case when tg_op = 'DELETE' then old.user_id else new.user_id end;
begin
  -- chỉ chặn người dùng (app); service role / dọn dữ liệu (cascade) không bị chặn
  if (select auth.uid()) is not null and (exists (select 1 from public.month_plans p where p.user_id = u and p.month = m and p.locked_at is not null)
     or (tg_op = 'UPDATE' and exists (select 1 from public.month_plans p where p.user_id = old.user_id and p.month = old.month and p.locked_at is not null))) then
    raise exception 'Tháng này đã chốt, không sửa được nữa';
  end if;
  return case when tg_op = 'DELETE' then old else new end;
end $$;

create trigger recurring_items_locked before insert or update or delete on public.recurring_items
  for each row execute function public.guard_locked_month();
create trigger category_budgets_locked before insert or update or delete on public.category_budgets
  for each row execute function public.guard_locked_month();

-- anon không gọi được hàm nào; trigger không cần quyền execute
revoke execute on function public.vn_month_start() from public, anon;
grant execute on function public.vn_month_start() to authenticated;
revoke execute on function public.guard_locked_month() from public, anon, authenticated;
