-- Titan v1.6.14 · Chốt tháng: kế hoạch một tháng đã qua vẫn sửa được cho tới khi người dùng mở Tổng kết tháng đó.
-- locked_at = lúc mở Tổng kết (sau khi tháng kết thúc); null = còn sửa được.
alter table public.month_plans add column locked_at timestamptz;
