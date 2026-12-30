import { ArrowLeft } from "lucide-react"
import { Button } from "@/components/ui/button"

export function RouteEditorHeader({ isEdit, onBack }) {
  return <header className="flex items-center gap-3">
    <Button type="button" variant="outline" size="icon" onClick={onBack} aria-label="Back to routes" className="h-11 w-11 shrink-0 rounded-xl bg-card">
      <ArrowLeft className="h-4 w-4" />
    </Button>
    <h1 className="text-xl font-bold tracking-tight sm:text-2xl">{isEdit ? "Edit route" : "Create route"}</h1>
  </header>
}
