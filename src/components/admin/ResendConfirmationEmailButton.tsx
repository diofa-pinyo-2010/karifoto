'use client';

import { useTransition } from 'react';

import { RotateCcwIcon } from 'lucide-react';

import { Button } from '@/components/ui/button';
import { toast } from '@/components/ui/toast';
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from '@/components/ui/tooltip';
import { resendConfirmationEmail } from '@/server/resend-confirmation-email';

export function ResendConfirmationEmailButton({
  shootingId,
}: {
  shootingId: string;
}) {
  const [pending, startTransition] = useTransition();

  function handleResend() {
    startTransition(async () => {
      const result = await resendConfirmationEmail(shootingId);
      if ('error' in result) {
        toast.add({ title: result.error, type: 'error' });
        return;
      }
      toast.add({
        title: 'Visszaigazoló levél újraküldése elindítva.',
        type: 'success',
      });
    });
  }

  return (
    <Tooltip>
      <TooltipTrigger
        render={
          <Button
            variant="ghost"
            size="icon-sm"
            onClick={handleResend}
            disabled={pending}
            aria-label="Újraküldés"
          >
            <RotateCcwIcon />
          </Button>
        }
      />
      <TooltipContent>
        <p>Újraküldés</p>
      </TooltipContent>
    </Tooltip>
  );
}
