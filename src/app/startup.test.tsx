import { render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { DEFAULT_SETTINGS } from '@/services/settings';
import { mockNativeRuntime, renderApp } from '@/test/render';
import { App } from './App';
import { LAST_PAGE_KEY, openStartupPage, rememberPage, startupPath } from './startup';

afterEach(() => {
  window.history.replaceState(null, '', '/');
});

describe('startup page (specification §15.1)', () => {
  it('names the overview, the library, the notes, or the page last shown', () => {
    expect(startupPath('overview')).toBe('/');
    expect(startupPath('library')).toBe('/library');
    expect(startupPath('notes')).toBe('/notes');
    // Nothing remembered yet: the overview.
    expect(startupPath('last_page')).toBe('/');
    rememberPage('/library?workspace=abc&kind=pdf');
    expect(startupPath('last_page')).toBe('/library?workspace=abc&kind=pdf');
  });

  it('never resumes on an address outside the application or a development page', () => {
    for (const stored of ['//example.com/page', 'https://example.com', '/dev/ui', 'library']) {
      localStorage.setItem(LAST_PAGE_KEY, stored);
      expect(startupPath('last_page')).toBe('/');
    }
    localStorage.setItem(LAST_PAGE_KEY, `/notes/${'x'.repeat(3000)}`);
    expect(startupPath('last_page')).toBe('/');
    // And such addresses are not remembered in the first place.
    localStorage.removeItem(LAST_PAGE_KEY);
    rememberPage('//example.com');
    rememberPage('/dev/ui');
    expect(localStorage.getItem(LAST_PAGE_KEY)).toBeNull();
  });

  it('keeps a page already in the address (a reload during development)', () => {
    window.history.replaceState(null, '', '/#/search?q=ne555');
    openStartupPage('library');
    expect(window.location.hash).toBe('#/search?q=ne555');
    window.history.replaceState(null, '', '/');
    openStartupPage('library');
    expect(window.location.hash).toBe('#/library');
  });

  it('opens the application on the page of the settings', async () => {
    mockNativeRuntime({ settings_get: () => ({ ...DEFAULT_SETTINGS, startupPage: 'notes' }) });
    render(<App />);
    expect(await screen.findByRole('heading', { level: 1, name: 'Notes' })).toBeInTheDocument();
    expect(window.location.hash).toBe('#/notes');
  });

  it('resumes on the page last shown', async () => {
    const first = renderApp('/library');
    await screen.findByRole('heading', { level: 1, name: 'Bibliothèque' });
    expect(localStorage.getItem(LAST_PAGE_KEY)).toBe('/library');
    await first.user.click(screen.getByRole('link', { name: 'Notes' }));
    await screen.findByRole('heading', { level: 1, name: 'Notes' });
    expect(localStorage.getItem(LAST_PAGE_KEY)).toBe('/notes');
    first.unmount();

    mockNativeRuntime({ settings_get: () => ({ ...DEFAULT_SETTINGS, startupPage: 'last_page' }) });
    render(<App />);
    expect(await screen.findByRole('heading', { level: 1, name: 'Notes' })).toBeInTheDocument();
  });
});
