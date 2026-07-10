export const GRADE_COLORS: Record<string, { bg: string; text: string; label: string }> = {
  A: { bg: 'var(--grade-a-bg)', text: 'var(--grade-a)', label: 'A 级 · 高意向' },
  B: { bg: 'var(--grade-b-bg)', text: 'var(--grade-b)', label: 'B 级 · 有兴趣' },
  C: { bg: 'var(--grade-c-bg)', text: 'var(--grade-c)', label: 'C 级 · 潜在' },
  D: { bg: 'var(--grade-d-bg)', text: 'var(--grade-d)', label: 'D 级 · 无意向' },
}

export const PIPELINE_STAGES = [
  { id: 'new', label: '新线索', color: '#6B7280' },
  { id: 'contacted', label: '已联系', color: '#3B82F6' },
  { id: 'qualifying', label: '需求确认', color: '#8B5CF6' },
  { id: 'proposal', label: '报价中', color: '#F97316' },
  { id: 'negotiation', label: '谈判中', color: '#EAB308' },
  { id: 'won', label: '已成交', color: '#22C55E' },
  { id: 'lost', label: '已输单', color: '#EF4444' },
]
