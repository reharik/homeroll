import { extractEmail } from '@packages/infrastructure/email';
import React, { useCallback, useMemo, useState } from 'react';
import styled from 'styled-components';
import type { AppError } from '../../domain/errors/errorTypes';

import { ShareContactType } from '../../graphql/generated/types';
import { AppErrorPanel } from '../../ui/AppErrorPanel';
import { FormInput } from '../../ui/FormInput';
import { MultiCombobox, type MultiComboboxOption } from '../../ui/MultiCombobox';
import { Button, HStack, VStack } from '../../ui/Primitives';
import { ShareTokenResult } from './ShareTokenResult';

export type GrantSharePublicLinkFormValues = {
  label?: string;
};

export type GrantShareUserFormValues = GrantSharePublicLinkFormValues & {
  grantedToHandles: string[];
};

type GrantShareFormProps = {
  suggestions: ShareContactType[];
  onSubmit: (input: GrantShareUserFormValues) => Promise<void>;
  /** When set, shows a "Create shareable link" path that does not require a handle. */
  onCreatePublicLink?: (input: GrantSharePublicLinkFormValues) => Promise<void>;
  /** Remove a saved recipient suggestion from history (by handle). */
  onDeleteContact?: (handle: string) => void;
  isLoading: boolean;
  errors: AppError[];
  createdToken?: string;
  onClose: () => void;
};

const trimmedOrUndefined = (value: string): string | undefined => {
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : undefined;
};

const normalizeRecipientInput = (input: string): string => input.trim().toLowerCase();

const findExistingRecipientOption = (
  input: string,
  options: readonly MultiComboboxOption[],
): MultiComboboxOption | undefined => {
  const normalized = normalizeRecipientInput(input);
  return options.find((option) => normalizeRecipientInput(option.display) === normalized);
};

const validateEmail = (input: string): string | undefined => {
  if (!input.trim()) {
    return 'Enter an email address';
  }
  if (!extractEmail(input)) {
    return 'Enter a valid email address';
  }
  return undefined;
};

const recipientsRequiredMessage = (hasPublicLinkPath: boolean): string =>
  hasPublicLinkPath
    ? 'Add at least one recipient to share with specific people, or use “Create shareable link” below.'
    : 'Add at least one recipient to share with specific people.';

const contactsToRecipientOptions = (contacts: ShareContactType[]): MultiComboboxOption[] =>
  contacts.map((contact) => ({
    value: normalizeRecipientInput(contact.handle),
    display: normalizeRecipientInput(contact.handle),
  }));

export const GrantShareForm = ({
  suggestions,
  onSubmit,
  onCreatePublicLink,
  onDeleteContact,
  isLoading,
  errors,
  createdToken,
  onClose,
}: GrantShareFormProps) => {
  const [recipients, setRecipients] = useState<MultiComboboxOption[]>([]);
  const [label, setLabel] = useState('');
  const [recipientsError, setRecipientsError] = useState<string | undefined>(undefined);

  const recipientOptions = useMemo(() => contactsToRecipientOptions(suggestions), [suggestions]);

  const setRecipientsValue = (value: MultiComboboxOption[]) => {
    setRecipients(value);
    if (recipientsError) {
      setRecipientsError(undefined);
    }
  };

  const validateRecipientEntry = useCallback(
    (input: string): string | undefined => {
      if (findExistingRecipientOption(input, recipientOptions)) {
        return undefined;
      }
      return validateEmail(input);
    },
    [recipientOptions],
  );

  const createRecipientItem = useCallback(
    (input: string): MultiComboboxOption => {
      const existing = findExistingRecipientOption(input, recipientOptions);
      if (existing) {
        return existing;
      }
      // validateRecipientEntry has already rejected input with no address, so the
      // fallback is only there to satisfy the type.
      const email = extractEmail(input) ?? input.trim();
      return { value: email, display: email };
    },
    [recipientOptions],
  );

  const sharedFormValues = (): GrantSharePublicLinkFormValues => ({
    label: trimmedOrUndefined(label),
  });

  const handleSubmit = async (event: React.ChangeEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (isLoading) {
      return;
    }
    // Picked suggestions keep their stored handle as `value` (deleteShareContact
    // matches it exactly), so extract here; a stored handle with no address in it is
    // dropped. Typed entries are already clean.
    const grantedToHandles = [
      ...new Set(recipients.flatMap((recipient) => extractEmail(recipient.value) ?? [])),
    ];
    if (grantedToHandles.length === 0) {
      setRecipientsError(recipientsRequiredMessage(Boolean(onCreatePublicLink)));
      return;
    }
    setRecipientsError(undefined);
    await onSubmit({
      grantedToHandles,
      ...sharedFormValues(),
    });
  };

  const handleCreateShareableLink = async () => {
    if (isLoading) {
      return;
    }
    setRecipientsError(undefined);
    await onCreatePublicLink?.(sharedFormValues());
  };

  if (createdToken) {
    return (
      <VStack gap={3}>
        <AppErrorPanel errors={errors} />
        <ShareTokenResult token={createdToken} />
        <Actions>
          <Button type="button" variant="primary" onClick={onClose}>
            Done
          </Button>
        </Actions>
      </VStack>
    );
  }

  return (
    <Form onSubmit={handleSubmit}>
      <VStack gap={3}>
        <AppErrorPanel errors={errors} />
        <MultiCombobox
          label="Recipients"
          value={recipients}
          onChange={setRecipientsValue}
          items={recipientOptions}
          allowCustomValue
          validateEntry={validateRecipientEntry}
          createCustomItem={createRecipientItem}
          separators={[',', ' ']}
          placeholder="user@example.com or @handle"
          disabled={isLoading}
          error={recipientsError}
          onDeleteItem={onDeleteContact}
          deleteItemLabel="Remove from saved contacts"
        />
        <FormInput
          label="Label (optional)"
          placeholder="e.g. Family album"
          value={label}
          onChange={(event: React.ChangeEvent<HTMLInputElement>) => setLabel(event.target.value)}
          disabled={isLoading}
        />
        {onCreatePublicLink && (
          <ShareableLinkBlock>
            <LinkDisclaimer>
              Anyone with the link can use the access level you select above. Do not share the link
              with people you do not trust. Access lasts until the share expires or you revoke it.
            </LinkDisclaimer>
            <Button
              type="button"
              variant="secondary"
              onClick={handleCreateShareableLink}
              disabled={isLoading}
            >
              {isLoading ? 'Please wait\u2026' : 'Create shareable link'}
            </Button>
          </ShareableLinkBlock>
        )}
        <Actions>
          <HStack gap={2}>
            <Button type="button" variant="secondary" onClick={onClose} disabled={isLoading}>
              Cancel
            </Button>
            <Button type="submit" variant="primary" disabled={isLoading}>
              {isLoading ? 'Please wait\u2026' : 'Share with user'}
            </Button>
          </HStack>
        </Actions>
      </VStack>
    </Form>
  );
};

const Form = styled.form`
  width: 100%;
`;

const ShareableLinkBlock = styled.div`
  display: flex;
  flex-direction: column;
  gap: ${({ theme }) => theme.spacing(1)};
  padding-top: ${({ theme }) => theme.spacing(0.5)};
  border-top: 1px solid ${({ theme }) => theme.color.border};
`;

const LinkDisclaimer = styled.p`
  margin: 0;
  font-size: 0.85rem;
  line-height: 1.4;
  color: ${({ theme }) => theme.color.bodyTextSecondary};
`;

const Actions = styled.div`
  display: flex;
  justify-content: flex-end;
  margin-top: ${({ theme }) => theme.spacing(1)};
`;
