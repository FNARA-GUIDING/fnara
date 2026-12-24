import { Injectable, Logger } from '@nestjs/common';

export interface Email {
  to: string;
  subject: string;
  text: string;
}

/** Sends email. A provider is one more class like the ones below, chosen in `CoreModule`. */
export abstract class Mailer {
  /** Rejects when the email could not be handed over. */
  abstract send(email: Email): Promise<void>;
}

/** For development (`API_EMAIL=log`): the email, with its secret link, goes to the log. */
@Injectable()
export class LogMailer extends Mailer {
  private readonly logger = new Logger('Email');

  async send({ to, subject, text }: Email): Promise<void> {
    this.logger.log(`To: ${to}\nSubject: ${subject}\n\n${text}`);
  }
}

/** Everywhere else until a provider is chosen: a log there must not hold links that let people in. */
@Injectable()
export class MissingMailer extends Mailer {
  async send(): Promise<void> {
    throw new Error('No email provider is set up');
  }
}
