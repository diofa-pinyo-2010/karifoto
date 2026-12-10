import { ExternalLinkIcon } from 'lucide-react';

import { Button } from '@/components/ui/button';
import {
  Item,
  ItemActions,
  ItemContent,
  ItemDescription,
  ItemTitle,
} from '@/components/ui/item';

export function ExternalLinkItem({
  title,
  description,
  href,
  linkLabel,
  actions,
}: {
  title: React.ReactNode;
  description?: React.ReactNode;
  href?: string | null;
  linkLabel?: string;
  /** Extra controls rendered before the link, e.g. a resend button. */
  actions?: React.ReactNode;
}) {
  return (
    <Item variant="outline" className="bg-card">
      <ItemContent>
        <ItemTitle>{title}</ItemTitle>
        {description != null && (
          <ItemDescription>{description}</ItemDescription>
        )}
      </ItemContent>

      {(href || actions != null) && (
        <ItemActions>
          {actions}
          {href && (
            <Button
              variant="ghost"
              nativeButton={false}
              render={
                <a
                  href={href}
                  target="_blank"
                  rel="noopener noreferrer"
                  aria-label={linkLabel}
                />
              }
            >
              {linkLabel}
              <ExternalLinkIcon />
            </Button>
          )}
        </ItemActions>
      )}
    </Item>
  );
}
