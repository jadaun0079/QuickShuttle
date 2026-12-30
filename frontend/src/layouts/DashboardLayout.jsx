import { createContext, useContext, useLayoutEffect, useMemo, useState } from "react"
import { Outlet } from "react-router-dom"
import { Sidebar } from "@/components/dashboard/Sidebar"

const DashboardSidebarContext = createContext(null)

export function useDashboardSidebar() {
  return (
    useContext(DashboardSidebarContext) || {
      mobileSidebarOpen: false,
      toggleMobileSidebar: () => {},
      closeMobileSidebar: () => {},
    }
  )
}

export default function DashboardLayout() {
  const [mobileSidebarOpen, setMobileSidebarOpen] = useState(false)

  useLayoutEffect(() => {
    const html = document.documentElement
    const body = document.body

    html.classList.add("dashboard-scroll-lock")
    body.classList.add("dashboard-scroll-lock")
    window.scrollTo(0, 0)

    return () => {
      html.classList.remove("dashboard-scroll-lock")
      body.classList.remove("dashboard-scroll-lock")
    }
  }, [])

  const sidebarControls = useMemo(
    () => ({
      mobileSidebarOpen,
      toggleMobileSidebar: () => setMobileSidebarOpen((open) => !open),
      closeMobileSidebar: () => setMobileSidebarOpen(false),
    }),
    [mobileSidebarOpen]
  )

  return (
    <DashboardSidebarContext.Provider value={sidebarControls}>
      <div className="flex h-dvh min-h-0 overflow-hidden bg-background">
        <Sidebar mobileOpen={mobileSidebarOpen} onMobileClose={sidebarControls.closeMobileSidebar} />
        {mobileSidebarOpen && (
          <button
            type="button"
            aria-label="Close sidebar backdrop"
            onClick={sidebarControls.closeMobileSidebar}
            className="fixed inset-0 z-30 bg-[#003152]/35 backdrop-blur-[1px] lg:hidden"
          />
        )}
        <main className="custom-scrollbar h-full min-h-0 min-w-0 flex-1 overflow-y-auto overscroll-contain">
          <Outlet />
        </main>
      </div>
    </DashboardSidebarContext.Provider>
  )
}
