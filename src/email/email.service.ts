import { Injectable, Logger, InternalServerErrorException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Resend } from 'resend';
import * as fs from 'fs/promises';
import * as path from 'path';
import * as handlebars from 'handlebars';

@Injectable()
export class EmailService {
  private readonly logger = new Logger(EmailService.name);
  private readonly resend: Resend;
  // ZoneCash branding
  // private readonly fromAddress = 'ZoneCash <contact@zonecashafs.com>';
  private readonly fromAddress: string;

  constructor(private readonly configService: ConfigService) {
    const fromAddress = this.configService.get<string>('fromAddress');
    if (!fromAddress) {
      this.logger.error('fromAddress is not defined in the environment variables.');
      throw new Error('fromAddress is not configured.');
    }
    this.fromAddress = fromAddress;
    const apiKey = this.configService.get<string>('RESEND_API_KEY');
    if (!apiKey) {
      this.logger.error('RESEND_API_KEY is not defined in the environment variables.');
      throw new Error('RESEND_API_KEY is not configured.');
    }

    this.resend = new Resend(apiKey);
    this.registerHandlebarsHelpers();
  }

  private registerHandlebarsHelpers() {
    handlebars.registerHelper('formatDate', (date: Date | string) => {
      if (!date) return 'N/A';
      const dateObj = typeof date === 'string' ? new Date(date) : date;
      if (isNaN(dateObj.getTime())) return 'Invalid Date';
      return dateObj.toLocaleDateString('fr-FR', {
        year: 'numeric',
        month: 'long',
        day: 'numeric',
      });
    });

    // Fèl Cash Brand Colors
    handlebars.registerHelper('primaryColor', () => '#2E7D32'); // Eco Green
    handlebars.registerHelper('accentColor', () => '#FFD600');  // Gold
    handlebars.registerHelper('secondaryColor', () => '#f4f4f7');
    handlebars.registerHelper('successColor', () => '#00C853');
    handlebars.registerHelper('dangerColor', () => '#D32F2F');

    handlebars.registerHelper('eq', (a: any, b: any) => a === b);
  }

  private async compileTemplate(fileName: string, context: any): Promise<string> {
    const filePath = path.join(process.cwd(), 'src', 'email', 'templates', `${fileName}.hbs`);
    try {
      const fileContent = await fs.readFile(filePath, 'utf-8');
      const template = handlebars.compile(fileContent);
      return template(context);
    } catch (error) {
      this.logger.error(`Error compiling template ${fileName}`, error instanceof Error ? error.stack : String(error));
      throw new Error(`Could not compile email template: ${fileName}`);
    }
  }

  private async sendTransactionalEmail(
    to: string,
    subject: string,
    templateName: string,
    context: Record<string, any>,
    errorContext: string,
  ) {
    try {
      const template = await this.compileTemplate(templateName, context);
      const result = await this.resend.emails.send({
        from: this.fromAddress,
        to,
        subject,
        html: template,
      });
      this.logger.log(`[${errorContext}] Email sent successfully to ${to}`);
      return result;
    } catch (error) {
      const err = error instanceof Error ? error : new Error(String(error));
      this.logger.error(`[${errorContext}] Failed to send email to ${to}`, err.stack);
      throw new InternalServerErrorException(`Failed to send email: ${err.message}`);
    }
  }

  async sendVerificationEmail(email: string, name: string, otp: string) {
    return this.sendTransactionalEmail(
      email,
      'Kòd Verifikasyon - ZoneCash',
      'verification-email',
      {
        name,
        otp,
        year: new Date().getFullYear(),
      },
      'VERIFICATION',
    );
  }

  async sendPasswordResetEmail(email: string, name: string, otp: string) {
    return this.sendTransactionalEmail(
      email,
      'Reyinisyalizasyon modpas ou - ZoneCash',
      'reset-password-email',
      {
        name,
        otp,
        year: new Date().getFullYear(),
      },
      'PASSWORD_RESET',
    );
  }

  async sendWelcomeEmail(email: string, name: string, setupLink?: string) {
    return this.sendTransactionalEmail(
      email,
      'Byenvini sou ZoneCash !',
      'welcome-credentials',
      {
        name,
        setupLink,
        year: new Date().getFullYear(),
      },
      'WELCOME',
    );
  }

  async sendNewDeviceOtpEmail(email: string, name: string, code: string) {
    return this.sendTransactionalEmail(
      email,
      'Kòd Verifikasyon Koneksyon - ZoneCash',
      'new-device-otp',
      {
        name,
        code,
        year: new Date().getFullYear(),
      },
      'NEW_DEVICE_OTP',
    );
  }

  async sendDepositOtpEmail(
    email: string,
    name: string,
    code: string,
    amount: number,
    currency: string,
  ) {
    return this.sendTransactionalEmail(
      email,
      'Kòd Konfimasyon Depo - ZoneCash',
      'deposit-otp',
      {
        name,
        code,
        amount: amount.toFixed(2),
        currency,
        year: new Date().getFullYear(),
      },
      'DEPOSIT_OTP',
    );
  }
}
