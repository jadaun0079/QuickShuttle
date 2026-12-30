import { useEffect, useState } from 'react'
import { adminApi } from '@/lib/api'

export function useSettlementReport(month, revision) {
  const [state, setState] = useState({ data: null, error: '', month: null })
  useEffect(() => {
    let active = true
    async function load() {
      setState({ data: null, error: '', month })
      try {
        const response = await adminApi.getPassengerSettlementReport(month)
        if (!response.success || !Array.isArray(response.data?.passengers)) throw new Error('Payment totals could not be loaded. Please retry.')
        if (active) setState({ data: response.data, error: '', month })
      } catch {
        if (active) setState({ data: null, error: 'Payment totals could not be loaded. Please retry.', month })
      }
    }
    void load()
    return () => { active = false }
  }, [month, revision])
  return state.month === month ? state : { data: null, error: '', month }
}
