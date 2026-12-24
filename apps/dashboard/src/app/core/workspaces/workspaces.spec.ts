import { TestBed } from '@angular/core/testing';
import type { WorkspaceSummary } from '@fnara/contracts';
import { Workspaces, websiteName } from './workspaces';

const workspace = (id: string): WorkspaceSummary => ({ id, name: id, role: 'owner', website: null, guides: 0 });

describe('Workspaces', () => {
  beforeEach(() => localStorage.removeItem('fnara.workspace'));

  it('starts new people at the first-run page, and others in their workspace', () => {
    const workspaces = TestBed.inject(Workspaces);
    expect(workspaces.startPage([])).toBe('/welcome');
    expect(workspaces.startPage([workspace('a')])).toBe('/w/a/overview');
    expect(workspaces.startPage([workspace('a'), workspace('b')])).toBe('/workspaces');
  });

  it('goes back to the workspace that was open last, unless it is gone', () => {
    const workspaces = TestBed.inject(Workspaces);
    workspaces.remember('b');
    expect(workspaces.startPage([workspace('a'), workspace('b')])).toBe('/w/b/overview');
    expect(workspaces.startPage([workspace('a'), workspace('c')])).toBe('/workspaces');
  });

  it('names a website without its protocol', () => {
    expect(websiteName('http://localhost:4200')).toBe('localhost:4200');
    expect(websiteName(null)).toBe('No website yet');
  });
});
