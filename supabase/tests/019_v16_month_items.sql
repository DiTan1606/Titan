-- Test v1.6.15: khoản cố định / ngân sách riêng từng tháng; tháng đã chốt không sửa được.
begin;

insert into auth.users (id, email, raw_user_meta_data, aud, role) values
  ('00000000-0000-0000-0000-0000000000a9', 'a9@test.local', '{}', 'authenticated', 'authenticated');

set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000a9","role":"authenticated"}', true);
do $$
declare
  cat uuid;
  nov uuid;
  ok boolean;
begin
  select id into cat from public.categories where kind = 'expense' and parent_id is null and system_key is null limit 1;
  insert into public.month_plans (month, income) values ('2026-11-01', 1000000), ('2026-12-01', 1000000);

  insert into public.recurring_items (month, name, amount, due_day) values ('2026-11-01', 'Trọ', 500000, 5) returning id into nov;
  -- chép sang tháng 12 rồi sửa: tháng 11 giữ nguyên
  insert into public.recurring_items (month, name, amount, due_day) values ('2026-12-01', 'Trọ', 600000, 5);
  update public.recurring_items set amount = 700000 where month = '2026-12-01';
  assert (select amount from public.recurring_items where id = nov) = 500000, 'Sửa tháng 12 không được đổi tháng 11';

  -- ngân sách cùng danh mục, hai tháng khác nhau
  insert into public.category_budgets (month, category_id, amount) values ('2026-11-01', cat, 100000), ('2026-12-01', cat, 200000);
  assert (select amount from public.category_budgets where month = '2026-11-01' and category_id = cat) = 100000, 'Ngân sách tháng 11 riêng';

  -- chốt tháng 11 → không sửa / xóa / thêm / chuyển tháng được nữa
  update public.month_plans set locked_at = now() where month = '2026-11-01';
  ok := false;
  begin update public.recurring_items set amount = 1 where id = nov; exception when others then ok := true; end;
  assert ok, 'Tháng đã chốt không sửa khoản cố định được';
  ok := false;
  begin delete from public.recurring_items where id = nov; exception when others then ok := true; end;
  assert ok, 'Tháng đã chốt không xóa khoản cố định được';
  ok := false;
  begin insert into public.recurring_items (month, name, amount) values ('2026-11-01', 'Mới', 1); exception when others then ok := true; end;
  assert ok, 'Tháng đã chốt không thêm khoản cố định được';
  ok := false;
  begin update public.category_budgets set amount = 1 where month = '2026-11-01'; exception when others then ok := true; end;
  assert ok, 'Tháng đã chốt không sửa ngân sách được';
  -- tháng 12 vẫn sửa bình thường
  update public.recurring_items set amount = 650000 where month = '2026-12-01';
  -- không ghi tháng → mặc định tháng hiện tại (bản app cũ)
  insert into public.recurring_items (name, amount) values ('Cũ', 1);
  assert (select month from public.recurring_items where name = 'Cũ') = public.vn_month_start(), 'Mặc định tháng hiện tại';
end $$;

select 'OK: 019_v16_month_items' as result;
rollback;
