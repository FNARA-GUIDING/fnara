import { ApplicationConfig, provideBrowserGlobalErrorListeners } from '@angular/core';
import { RouteReuseStrategy, provideRouter, withInMemoryScrolling, withPreloading } from '@angular/router';
import { providePrimeNG } from 'primeng/config';

import { routes } from './app.routes';
import { PreloadSignin } from './core/auth/preload-signin';
import { WorkspaceReuse } from './core/workspaces/workspace-reuse';
import { DARK_MODE_SELECTOR, FnaraPreset } from './theme';

export const appConfig: ApplicationConfig = {
  providers: [
    provideBrowserGlobalErrorListeners(),
    provideRouter(routes, withInMemoryScrolling({ scrollPositionRestoration: 'enabled' }), withPreloading(PreloadSignin)),
    { provide: RouteReuseStrategy, useClass: WorkspaceReuse },
    providePrimeNG({
      theme: {
        preset: FnaraPreset,
        options: {
          darkModeSelector: DARK_MODE_SELECTOR,
          cssLayer: { name: 'primeng', order: 'theme, base, primeng, components, utilities' },
        },
      },
    }),
  ],
};
