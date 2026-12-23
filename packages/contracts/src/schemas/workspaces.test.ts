import { describe, expect, it } from 'vitest';
import { newInvitationSchema, newWorkspaceSchema } from './index.js';

describe('a new workspace', () => {
  const website = 'https://app.example.com/login';

  it('takes a name, without the spaces around it, and any page of the app', () => {
    expect(newWorkspaceSchema.parse({ name: ' Acme ', website })).toEqual({ name: 'Acme', website });
    expect(newWorkspaceSchema.safeParse({ name: 'Acme', website: 'http://localhost:4200' }).success).toBe(true);
  });

  it.each(['', '  ', 'two\nlines', 'a\0b', 'x'.repeat(101)])('refuses the name %j', (name) => {
    expect(newWorkspaceSchema.safeParse({ name, website }).success).toBe(false);
  });

  it.each(['app.example.com', 'ftp://example.com', 'https://me@example.com', 'https://*.example.com', 'https://%2A', '/login'])('refuses the website %j', (value) => {
    expect(newWorkspaceSchema.safeParse({ name: 'Acme', website: value }).success).toBe(false);
  });
});

describe('a new invitation', () => {
  it('keeps the address in small letters', () => {
    expect(newInvitationSchema.parse({ email: 'New.Person@Example.com', role: 'editor' })).toEqual({ email: 'new.person@example.com', role: 'editor' });
  });

  it.each([
    { email: 'nobody', role: 'editor' },
    { email: 'new@example.com', role: 'admin' },
    { email: 'new@example.com' },
  ])('refuses %j', (value) => {
    expect(newInvitationSchema.safeParse(value).success).toBe(false);
  });
});
