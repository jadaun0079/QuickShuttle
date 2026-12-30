import { AlertCircle } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"

export function PaymentRefundDialog({ open, onOpenChange, transaction, submitting, onConfirm }) {
  return (
      <Dialog open={open} onOpenChange={(value) => { if (!submitting) onOpenChange(value) }}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-full bg-amber-500/15">
              <AlertCircle className="h-7 w-7 text-amber-600" />
            </div>
            <DialogTitle className="text-center">Initiate refund?</DialogTitle>
            <DialogDescription className="text-center">
              You are about to refund{" "}
              <span className="font-semibold text-foreground">₹{transaction?.refundActionAmount ?? transaction?.refundableAmount ?? transaction?.amount}</span> to{" "}
              <span className="font-semibold text-foreground">{transaction?.userId?.name}</span> through the original payment method (card, UPI, or net banking).
              PhonePe will confirm completion. Wallet payments return to the QuickShuttle wallet. This cannot be undone.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter className="flex-col gap-2 sm:flex-col">
            <Button type="button" className="w-full" disabled={submitting} onClick={onConfirm}>
              {submitting ? "Submitting refund…" : "Confirm refund"}
            </Button>
            <Button type="button" variant="outline" className="w-full" disabled={submitting} onClick={() => onOpenChange(false)}>
              Cancel
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
  )
}
