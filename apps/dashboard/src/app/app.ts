import { Component } from '@angular/core';
import { RouterOutlet } from '@angular/router';

@Component({
  selector: 'app-root',
  imports: [RouterOutlet],
  template: `
    <main class="mx-auto max-w-5xl p-6">
      <router-outlet />
    </main>
  `,
})
export class App {}
