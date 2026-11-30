import { useQueryClient } from '@tanstack/react-query'
import { Trash2 } from 'lucide-react'
import { useState } from 'react'
import { CategoryPicker } from '../../components/CategoryPicker'
import { MoneyInput } from '../../components/MoneyInput'
import { type Category, linkNamedSubcategory, type RecurringItem } from '../../lib/data'
import { supabase } from '../../lib/supabase'
import { Button } from '../../ui/Button'
import { Sheet } from '../../ui/Sheet'
import { useToast } from '../../ui/toast-context'

function useSaver() {
  const qc = useQueryClient()
  const toast = useToast()
  const [busy, setBusy] = useState(false)
  async function run(action: () => PromiseLike<{ error: { message: string } | null }>, ok: string, done: () => void) {
    setBusy(true)
    const { error } = await action()
    setBusy(false)
    if (error) return toast(error.message, { tone: 'error' })
    await qc.invalidateQueries({ queryKey: ['plan'] })
    await qc.invalidateQueries({ queryKey: ['funds'] })
    await qc.invalidateQueries({ queryKey: ['categories'] })
    toast(ok, { tone: 'success' })
    done()
  }
  return { busy, run }
}

function Field(props: { label: string; hint?: string; children: React.ReactNode }) {
  return (
    <label className="flex flex-col gap-1.5">
      <span className="text-sm font-bold text-ink-600">{props.label}</span>
      {props.children}
      {props.hint && <span className="text-xs text-ink-400">{props.hint}</span>}
    </label>
  )
}

// ─────────────────────────────────────────────────────────────
// Khoản cố định: tạo / sửa / tắt / xóa
// ─────────────────────────────────────────────────────────────
export function RecurringSheet(props: {
  month: string
  item: RecurringItem | 'new' | null
  categories: Category[]
  recurring?: RecurringItem[]
  onClose: () => void
  onCreatedCategory: () => void
}) {
  const item = props.item === 'new' ? null : props.item
  return (
    <Sheet open={props.item !== null} onClose={props.onClose} title={item ? 'Sửa khoản cố định' : 'Thêm khoản cố định'}>
      {props.item !== null && <RecurringForm key={item?.id ?? 'new'} {...props} item={item} />}
    </Sheet>
  )
}

function RecurringForm(props: {
  month: string
  item: RecurringItem | null
  categories: Category[]
  recurring?: RecurringItem[]
  onClose: () => void
  onCreatedCategory: () => void
}) {
  const { busy, run } = useSaver()
  const [name, setName] = useState(props.item?.name ?? '')
  const [amount, setAmount] = useState<number | null>(props.item?.amount ?? null)
  const [dueDay, setDueDay] = useState(props.item?.dueDay?.toString() ?? '')
  // V16-15: chỉ chọn danh mục lớn; tên khoản là danh mục chi tiết
  const current = props.categories.find((c) => c.id === props.item?.categoryId)
  const [parentId, setParentId] = useState<string | null>(current ? (current.parentId ?? current.id) : null)
  const [active, setActive] = useState(props.item?.active ?? true)
  const day = dueDay ? Number(dueDay) : null
  const valid = name.trim() && amount && parentId && (day === null || (day >= 1 && day <= 31))
  const parentName = props.categories.find((c) => c.id === parentId)?.name

  return (
    <div className="flex flex-col gap-4">
      <Field label="Tên">
        <input
          value={name}
          onChange={(e) => setName(e.target.value)}
          placeholder="Tiền trọ, Google AI Pro, 4G…"
          className="h-12 rounded-2xl border-2 border-ink-100 px-4 text-base font-semibold outline-none placeholder:font-normal placeholder:text-ink-400 focus:border-brand-300"
        />
      </Field>
      <div className="grid grid-cols-[1fr_6.5rem] gap-3">
        <Field label="Số tiền mỗi tháng">
          <MoneyInput value={amount} onChange={setAmount} />
        </Field>
        <Field label="Ngày đến hạn">
          <input
            inputMode="numeric"
            value={dueDay}
            maxLength={2}
            onChange={(e) => setDueDay(e.target.value.replace(/\D/g, ''))}
            placeholder="5"
            className="num h-14 rounded-2xl border-2 border-ink-100 text-center text-2xl font-extrabold outline-none placeholder:text-ink-300 focus:border-brand-300"
          />
        </Field>
      </div>
      <Field
        label="Danh mục"
        hint={
          parentId && name.trim()
            ? `Khi trả, ghi chi vào ${parentName} → ${name.trim()} là Titan tính vào khoản này`
            : 'Tên khoản sẽ thành danh mục chi tiết trong danh mục bạn chọn'
        }
      >
        <CategoryPicker categories={props.categories} kind="expense" value={parentId} onChange={setParentId} parentOnly />
      </Field>
      <label className="flex items-center justify-between rounded-2xl bg-ink-50 px-4 py-3 font-bold">
        Đang dùng
        <input type="checkbox" checked={active} onChange={(e) => setActive(e.target.checked)} className="size-5 accent-brand-400" />
      </label>
      <div className="flex gap-2">
        {props.item && (
          <Button
            variant="danger"
            aria-label="Xóa"
            icon={<Trash2 size={20} />}
            disabled={busy}
            onClick={() => run(() => supabase.from('recurring_items').delete().eq('id', props.item!.id), 'Đã xóa', props.onClose)}
          />
        )}
        <Button
          variant="primary"
          full
          disabled={busy || !valid}
          onClick={() => {
            run(
              async () => {
                // chỉ đổi tên danh mục chi tiết khi không khoản nào khác (kể cả của tháng khác) dùng chung
                let shared = false
                if (props.item?.categoryId) {
                  const other = await supabase
                    .from('recurring_items')
                    .select('id', { count: 'exact', head: true })
                    .eq('category_id', props.item.categoryId)
                    .neq('id', props.item.id)
                  if (other.error) return { error: other.error }
                  shared = (other.count ?? 0) > 0
                }
                let category_id: string
                try {
                  category_id = await linkNamedSubcategory(parentId!, name, props.categories, {
                    categoryId: props.item?.categoryId ?? null,
                    canRename: !shared,
                  })
                } catch (e) {
                  return { error: { message: (e as Error).message } }
                }
                props.onCreatedCategory()
                const row = { month: props.month, name: name.trim(), amount: amount ?? 0, due_day: day, category_id, active }
                return props.item
                  ? supabase.from('recurring_items').update(row).eq('id', props.item.id)
                  : supabase.from('recurring_items').insert(row)
              },
              'Đã lưu khoản cố định',
              props.onClose,
            )
          }}
        >
          Lưu
        </Button>
      </div>
    </div>
  )
}
