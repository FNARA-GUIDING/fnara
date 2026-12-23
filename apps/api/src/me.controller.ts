import { Controller, Get } from '@nestjs/common';
import type { Account } from '@fnara/contracts';
import { CurrentAccount } from './access/access.js';

@Controller('v1/me')
export class MeController {
  @Get()
  me(@CurrentAccount() account: Account): Account {
    return account;
  }
}
