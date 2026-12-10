'use client';

import { EditableTextField } from '@/components/EditableTextField';
import { toast } from '@/components/ui/toast';
import { changeClientEmail } from '@/server/client-email';

export function ClientEmailField({
  photoShootingId,
  clientProfileId,
  email,
}: {
  photoShootingId: string;
  clientProfileId: string;
  email: string;
}) {
  async function handleSave(value: string | null) {
    const result = await changeClientEmail(
      photoShootingId,
      clientProfileId,
      value,
    );

    if ('error' in result) {
      toast.add({ title: result.error, type: 'error' });
      return result;
    }

    toast.add({ title: 'E-mail cím módosítva.', type: 'success' });
  }

  return <EditableTextField type="email" value={email} onSave={handleSave} />;
}
