import { Suspense } from "react"
import { DashboardShell } from "../components/dashboard-shell"
import { DashboardLayout } from "../components/dashboard-layout"
import { AuthGuard } from "../../(auth)/components/auth-guard"

export default function DashboardPage() {
  return (
    <AuthGuard>
      <DashboardLayout>
        <Suspense
          fallback={
            <div className="flex min-h-[40vh] items-center justify-center">
              <div className="h-8 w-8 animate-spin rounded-full border-b-2 border-primary" />
            </div>
          }
        >
          <DashboardShell />
        </Suspense>
      </DashboardLayout>
    </AuthGuard>
  )
}

