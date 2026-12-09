import { Barcode } from "lucide-react";
import { useState } from "react";
import { Input } from "@/components/ui/input";

export function SaleBarcodeInput({
  disabled,
  onScan,
}: {
  disabled: boolean;
  onScan: (sku: string) => { ok: boolean; message: string };
}) {
  const [feedback, setFeedback] = useState<{ ok: boolean; message: string } | null>(null);
  return (
    <div className="space-y-1 px-3 pt-3">
      <label htmlFor="sale-barcode" className="flex items-center gap-1.5 text-xs font-semibold">
        <Barcode className="size-4 text-[#D4AF37]" aria-hidden="true" />
        Escanear producto
      </label>
      <Input
        id="sale-barcode"
        className="h-9 border-[#D4AF37]/60 focus-visible:ring-[#D4AF37]"
        placeholder="Escanea o escribe el código de barras..."
        aria-describedby="sale-barcode-help"
        autoComplete="off"
        autoCapitalize="none"
        spellCheck={false}
        disabled={disabled}
        onKeyDown={(event) => {
          if (event.key !== "Enter" || event.nativeEvent.isComposing) return;
          event.preventDefault();
          event.stopPropagation();
          if (event.repeat || !event.currentTarget.value.trim()) return;
          const result = onScan(event.currentTarget.value);
          setFeedback(result);
          if (result.ok) event.currentTarget.value = "";
          else event.currentTarget.select();
        }}
      />
      <p
        id="sale-barcode-help"
        role="status"
        className={`truncate text-xs ${feedback?.ok === false ? "text-destructive" : "text-muted-foreground"}`}
        title={feedback?.message}
      >
        {feedback?.message ?? "El producto se agregará automáticamente al escanear."}
      </p>
      <div className="flex items-center gap-2 text-xs text-muted-foreground before:h-px before:flex-1 before:bg-border after:h-px after:flex-1 after:bg-border">
        o buscar manualmente
      </div>
    </div>
  );
}
