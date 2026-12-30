import { useCallback, useRef, useState } from "react";
import { Copy, Loader2 } from "lucide-react";
import { toast } from "react-hot-toast";
import { Button } from "@/components/ui/button";

export function CopyActionButton({ label, onCopy, onCopied, confirmMessage, ...props }) {
  const [copying, setCopying] = useState(false);
  const pending = useRef(false);
  const handleCopy = useCallback(async (event) => {
    event.stopPropagation();
    if (pending.current) return;
    if (confirmMessage && !window.confirm(confirmMessage)) return;
    pending.current = true;
    setCopying(true);
    try {
      const result = await onCopy();
      if (!result?.success) throw new Error(result?.message || "Copy failed. Please try again.");
      toast.success(result.data?.routeName ? `Created ${result.data.routeName}` : "Trip copied successfully");
      await onCopied?.(result.data);
    } catch (error) {
      toast.error(error.message || "Copy failed. Please try again.");
    } finally {
      pending.current = false;
      setCopying(false);
    }
  }, [confirmMessage, onCopy, onCopied]);

  return (
    <Button
      {...props}
      type="button"
      size="icon"
      disabled={copying}
      aria-label={label}
      title={label}
      aria-busy={copying}
      onClick={handleCopy}
    >
      {copying ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Copy className="h-3.5 w-3.5" />}
    </Button>
  );
}
