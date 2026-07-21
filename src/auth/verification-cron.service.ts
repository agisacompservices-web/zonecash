import { Injectable, Logger } from '@nestjs/common';
import { Cron, CronExpression } from '@nestjs/schedule';
import { UsersService } from '../users/users.service';
import { EmailService } from '../email/email.service';
import { Expo } from 'expo-server-sdk';
import { PrismaService } from '../prisma/prisma.service';

@Injectable()
export class VerificationCronService {
  private readonly logger = new Logger(VerificationCronService.name);
  private expo = new Expo();

  constructor(
    private readonly usersService: UsersService,
    private readonly emailService: EmailService,
    private readonly prisma: PrismaService,
  ) {}

  @Cron(CronExpression.EVERY_HOUR) // Check every hour for users hitting the 24h mark
  async handleVerificationReminders() {
    this.logger.log('Running verification reminder job...');

    const usersToRemind = await this.usersService.findUsersForVerificationReminder();

    for (const user of usersToRemind) {
      try {
        const otp = Math.floor(100000 + Math.random() * 900000).toString();
        const verificationExpires = new Date();
        verificationExpires.setHours(verificationExpires.getHours() + 1);

        // Update DB
        await this.usersService.update(user.id, {
          verificationToken: otp,
          verificationExpires,
          lastVerificationReminder: new Date(),
        });

        // Send Email
        await this.emailService.sendVerificationEmail(user.email, user.fullName, otp);
        this.logger.log(`Sent verification email to ${user.email}`);

        // Try to send Push Notification
        const trustedDevices = user.trustedDevices as any[];
        if (trustedDevices && trustedDevices.length > 0) {
          const messages: any[] = [];
          for (const device of trustedDevices) {
            const pushToken = device.expoPushToken || device.pushToken;
            if (pushToken && Expo.isExpoPushToken(pushToken)) {
              messages.push({
                to: pushToken,
                sound: 'default' as const,
                title: 'Verify your email!',
                body: `We sent you a new code. Tap here to verify your account.`,
                data: { route: '/(auth)/verify', email: user.email },
              });
            }
          }

          if (messages.length > 0) {
            await this.expo.sendPushNotificationsAsync(messages);
            this.logger.log(`Sent push notification to ${user.email}`);
          } else {
            this.logger.log(`No valid push tokens found for ${user.email}`);
          }
        }
      } catch (error) {
        this.logger.error(`Failed to process verification reminder for ${user.email}`, error);
      }
    }
    
    this.logger.log(`Completed verification reminder job. Processed ${usersToRemind.length} users.`);
  }

  @Cron(CronExpression.EVERY_MINUTE)
  async handleScheduledPayments() {
    this.logger.log('Running scheduled payments job...');
    const now = new Date();

    const pendingTxs = await this.prisma.transaction.findMany({
      where: {
        status: 'PENDING',
        date: { lte: now },
      },
      include: {
        account: true,
      }
    });

    if (pendingTxs.length === 0) {
      this.logger.log('No pending scheduled payments due.');
      return;
    }

    this.logger.log(`Found ${pendingTxs.length} pending scheduled payments to process.`);

    for (const tx of pendingTxs) {
      try {
        const match = tx.description.match(/\|\|to:(.+?)\|\|/);
        if (!match) {
          this.logger.warn(`Could not parse destination account ID from description: ${tx.description}`);
          await this.prisma.transaction.update({
            where: { id: tx.id },
            data: { status: 'FAILED' },
          });
          continue;
        }

        const toAccountId = match[1];
        const fromAccount = tx.account;
        const toAccount = await this.prisma.account.findUnique({
          where: { id: toAccountId },
          include: { user: { select: { fullName: true } } },
        });

        if (!toAccount) {
          this.logger.warn(`Destination account ${toAccountId} not found.`);
          await this.prisma.transaction.update({
            where: { id: tx.id },
            data: { status: 'FAILED' },
          });
          continue;
        }

        const amount = Math.abs(Number(tx.amount));
        const fromCurrency = fromAccount.currency;
        const toCurrency = toAccount.currency;

        let toAmount = amount;
        let rateUsed: { vente: number; achat: number } | null = null;

        if (fromCurrency !== toCurrency) {
          const rate = await this.prisma.exchangeRate.findFirst({
            orderBy: { createdAt: 'desc' },
          });
          if (rate) {
            rateUsed = { vente: Number(rate.vente), achat: Number(rate.achat) };
            if (fromCurrency === 'USD' && toCurrency === 'HTG') {
              toAmount = amount * rateUsed.achat;
            } else if (fromCurrency === 'HTG' && toCurrency === 'USD') {
              toAmount = amount / rateUsed.vente;
            }
            toAmount = Math.round(toAmount * 100) / 100;
          }
        }

        const senderName = fromAccount.name || 'Personal Account';
        const recipientName = toAccount.name || toAccount.user.fullName;
        
        const cleanDescription = tx.description.replace(/\|\|to:.+?\|\|/, '').trim();

        await this.prisma.$transaction([
          this.prisma.transaction.update({
            where: { id: tx.id },
            data: { 
              status: 'COMPLETED',
              description: cleanDescription,
            },
          }),
          this.prisma.transaction.create({
            data: {
              accountId: toAccount.id,
              type: tx.type,
              amount: toAmount,
              description: `From ${senderName} (Scheduled)`,
              status: 'COMPLETED',
            },
          }),
          this.prisma.account.update({
            where: { id: toAccount.id },
            data: { balance: { increment: toAmount } },
          }),
        ]);

        this.logger.log(`Successfully processed scheduled payment of ${amount} from ${fromAccount.accountNumber} to ${toAccount.accountNumber}.`);

        // Send notifications
        try {
          const savedSenderNotification = await this.prisma.notification.create({
            data: {
              userId: fromAccount.userId,
              title: tx.type === 'BILL_PAYMENT' ? 'Bill Payment executed' : 'Transfer executed',
              message: tx.type === 'BILL_PAYMENT' 
                ? `Scheduled payment of ${fromCurrency} ${amount.toFixed(2)} to ${recipientName} was successful.`
                : `Scheduled transfer of ${fromCurrency} ${amount.toFixed(2)} to ${recipientName} was successful.`,
              type: 'TRANSACTION',
              data: {
                type: 'TRANSACTION',
                transactionType: tx.type,
                fromAmount: amount,
                toAmount,
                fromCurrency,
                toCurrency,
                rate: rateUsed,
                status: 'COMPLETED',
              },
            },
          });

          const savedRecipientNotification = await this.prisma.notification.create({
            data: {
              userId: toAccount.userId,
              title: tx.type === 'BILL_PAYMENT' ? 'Payment received' : 'Transfer received',
              message: tx.type === 'BILL_PAYMENT' 
                ? `You received a scheduled payment of ${toCurrency} ${toAmount.toFixed(2)} from ${senderName}.`
                : `You received a scheduled transfer of ${toCurrency} ${toAmount.toFixed(2)} from ${senderName}.`,
              type: 'TRANSACTION',
              data: {
                type: 'TRANSACTION',
                transactionType: tx.type,
                fromAmount: amount,
                toAmount,
                fromCurrency,
                toCurrency,
                rate: rateUsed,
                status: 'COMPLETED',
              },
            },
          });

          // Send push to Sender
          const senderUser = await this.prisma.user.findUnique({
            where: { id: fromAccount.userId },
            select: { trustedDevices: true }
          });
          if (senderUser && senderUser.trustedDevices) {
            const senderDevices = senderUser.trustedDevices as any[];
            const messages: any[] = [];
            for (const d of senderDevices) {
              const token = d.expoPushToken || d.pushToken;
              if (token && Expo.isExpoPushToken(token)) {
                messages.push({
                  to: token,
                  sound: 'default' as const,
                  title: tx.type === 'BILL_PAYMENT' ? 'Bill Payment executed' : 'Transfer executed',
                  body: tx.type === 'BILL_PAYMENT' 
                    ? `Scheduled payment of ${fromCurrency} ${amount.toFixed(2)} to ${recipientName} was successful.`
                    : `Scheduled transfer of ${fromCurrency} ${amount.toFixed(2)} to ${recipientName} was successful.`,
                  data: {
                    type: 'TRANSACTION',
                    notificationId: savedSenderNotification.id,
                    transactionType: tx.type,
                    status: 'COMPLETED',
                  },
                });
              }
            }
            if (messages.length > 0) {
              await this.expo.sendPushNotificationsAsync(messages).catch(() => {});
            }
          }

          // Send push to Recipient
          const recipientUser = await this.prisma.user.findUnique({
            where: { id: toAccount.userId },
            select: { trustedDevices: true }
          });
          if (recipientUser && recipientUser.trustedDevices) {
            const recipientDevices = recipientUser.trustedDevices as any[];
            const messages: any[] = [];
            for (const d of recipientDevices) {
              const token = d.expoPushToken || d.pushToken;
              if (token && Expo.isExpoPushToken(token)) {
                messages.push({
                  to: token,
                  sound: 'default' as const,
                  title: tx.type === 'BILL_PAYMENT' ? 'Payment received' : 'Transfer received',
                  body: tx.type === 'BILL_PAYMENT' 
                    ? `You received a scheduled payment of ${toCurrency} ${toAmount.toFixed(2)} from ${senderName}.`
                    : `You received a scheduled transfer of ${toCurrency} ${toAmount.toFixed(2)} from ${senderName}.`,
                  data: {
                    type: 'TRANSACTION',
                    notificationId: savedRecipientNotification.id,
                    transactionType: tx.type,
                    status: 'COMPLETED',
                  },
                });
              }
            }
            if (messages.length > 0) {
              await this.expo.sendPushNotificationsAsync(messages).catch(() => {});
            }
          }
        } catch (notifErr: any) {
          this.logger.error(`Error sending notifications for scheduled payment ${tx.id}:`, notifErr);
        }
      } catch (err: any) {
        this.logger.error(`Error processing scheduled payment transaction ${tx.id}:`, err);
      }
    }
  }
}
