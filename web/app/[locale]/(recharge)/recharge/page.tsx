"use client"

import { Suspense, useEffect, useState } from "react"
import { useRouter, useSearchParams } from "next/navigation"
import { toast } from "sonner"
import { DashboardLayout } from "../../(dashboard)/components/dashboard-layout"
import { AuthGuard } from "../../(auth)/components/auth-guard"
import { RechargeForm } from "../components/recharge-form"
import { PaymentQrcode } from "../components/payment-qrcode"
import { StripeChargePending } from "../components/stripe-charge-pending"
import { useI18n } from "@/lib/i18n-context"
import type { CreateRechargeOrderResult } from "../domain/recharge.types"

function RechargePageContent() {
  const { t, locale } = useI18n()
  const router = useRouter()
  const searchParams = useSearchParams()
  const [order, setOrder] = useState<CreateRechargeOrderResult | null>(null)

  const handleOrderCreated = (newOrder: CreateRechargeOrderResult) => {
    if (newOrder.payProvider === 'STRIPE') {
      if (newOrder.payUrl) {
        window.location.href = newOrder.payUrl
        return
      }
      if (newOrder.stripeChargeStatus === 'succeeded' && newOrder.paid) {
        toast.success(t('recharge.toastRechargeSuccess'))
        router.push(`/${locale}/dashboard`)
        return
      }
      setOrder(newOrder)
      return
    }
    // 支付宝：跳转电脑收银台（excashier）
    if (newOrder.payProvider === 'ALIPAY' && newOrder.payUrl) {
      try {
        sessionStorage.setItem('pendingAlipayRechargeOrderId', newOrder.orderId)
      } catch {
        /* ignore */
      }
      window.location.href = newOrder.payUrl
      return
    }
    setOrder(newOrder)
  }

  const handleClose = () => setOrder(null)

  const renderOrderView = () => {
    if (!order) return null
    if (order.payProvider === 'STRIPE') {
      return <StripeChargePending order={order} onClose={handleClose} />
    }
    return <PaymentQrcode order={order} onClose={handleClose} />
  }

  useEffect(() => {
    const stripe = searchParams.get('stripe')
    if (stripe === 'success') {
      toast.success(t('recharge.stripeReturnSuccess'))
    } else if (stripe === 'cancel') {
      toast.info(t('recharge.stripeReturnCancel'))
    }
    if (stripe) {
      const url = new URL(window.location.href)
      url.searchParams.delete('stripe')
      url.searchParams.delete('session_id')
      window.history.replaceState({}, '', url.pathname + url.search)
    }
  }, [searchParams, t])

  // 兼容旧 return_url：曾回充值页，统一转到 dashboard
  useEffect(() => {
    if (searchParams.get('alipay') === 'success') {
      router.replace(`/${locale}/dashboard?alipay=success`)
    }
  }, [searchParams, locale, router])

  return (
    <AuthGuard>
      <DashboardLayout>
        <div className="p-6">
          <div className="mb-6">
            <h1 className="text-lg font-semibold mb-1">{t("recharge.title")}</h1>
            <p className="text-xs text-muted-foreground">{t("recharge.subtitle")}</p>
          </div>

          {order ? renderOrderView() : <RechargeForm onOrderCreated={handleOrderCreated} />}
        </div>
      </DashboardLayout>
    </AuthGuard>
  )
}

export default function RechargePage() {
  return (
    <Suspense
      fallback={
        <div className="min-h-screen flex items-center justify-center">
          <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-primary" />
        </div>
      }
    >
      <RechargePageContent />
    </Suspense>
  )
}
