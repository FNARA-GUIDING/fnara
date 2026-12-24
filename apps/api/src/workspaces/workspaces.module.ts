import { Module } from '@nestjs/common';
import { AcceptInvitationController, InvitationsController } from './invitations.controller.js';
import { MembersController } from './members.controller.js';
import { WorkspacesController } from './workspaces.controller.js';

@Module({ controllers: [WorkspacesController, MembersController, InvitationsController, AcceptInvitationController] })
export class WorkspacesModule {}
