import { Component } from '@angular/core';
import { CardModule } from 'primeng/card';
import { TagModule } from 'primeng/tag';

@Component({
  selector: 'app-health',
  imports: [CardModule, TagModule],
  template: `
    <p-card header="Fnara dashboard">
      <p-tag value="ok" severity="success" />
    </p-card>
  `,
})
export class Health {}
