"use client";

import { useTransition } from "react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { addCampaignSpend } from "@/features/campaigns/actions";

export function SpendForm({ campaignId }: { campaignId: string }) {
  const [pending, startTransition] = useTransition();

  function handleSubmit(formData: FormData) {
    const amount = Number(formData.get("amount"));
    startTransition(async () => {
      const result = await addCampaignSpend({ campaignId, amount });
      if (result.ok) {
        toast.success("Spend actualizado");
        (document.getElementById(`spend-${campaignId}`) as HTMLFormElement)?.reset();
      } else {
        toast.error(result.error);
      }
    });
  }

  return (
    <form
      id={`spend-${campaignId}`}
      action={handleSubmit}
      className="flex w-full min-w-0 items-center gap-2"
    >
      <Input
        name="amount"
        type="number"
        min={1}
        step={0.01}
        placeholder="Monto"
        className="h-9 min-w-0 flex-1"
        required
      />
      <Button type="submit" size="sm" variant="outline" className="shrink-0" disabled={pending}>
        + Spend
      </Button>
    </form>
  );
}
