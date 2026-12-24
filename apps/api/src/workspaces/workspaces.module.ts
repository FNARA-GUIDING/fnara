import { Module } from '@nestjs/common';
import { AcceptInvitationController, InvitationsController } from './invitations.controller.js';
import { MembersController } from './members.controller.js';
import { SearchController } from './search.controller.js';
import { WorkspacesController } from './workspaces.controller.js';

@Module({ controllers: [WorkspacesController, MembersController, InvitationsController, AcceptInvitationController, SearchController] })
export class WorkspacesModule {}
