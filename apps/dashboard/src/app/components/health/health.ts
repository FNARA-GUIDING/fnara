import { Component } from '@angular/core';
import { CardModule } from 'primeng/card';
import { TagModule } from 'primeng/tag';

@Component({
  selector: 'app-health',
  imports: [CardModule, TagModule],
  templateUrl: './health.html',
})
export class Health { }
