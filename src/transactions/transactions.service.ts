import {
  Injectable,
  NotFoundException,
  ForbiddenException,
  BadRequestException,
} from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { NotificationsService } from '../notifications/notifications.service';
import { ExchangeRateService } from '../exchange-rate/exchange-rate.service';
import { CreateTransactionDto } from './dto/create-transaction.dto';
import { TransferDto } from './dto/transfer.dto';

const TYPE_LABELS: Record<string, string> = {
  DEPOSIT: 'Depo',
  WITHDRAWAL: 'Retrè',
  TRANSFER: 'Transfè',
  SERVICE_PAYMENT: 'Pèman Sèvis',
  EXTERNAL_DEPOSIT: 'Depo Ekstèn',
};

@Injectable()
export class TransactionsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly notifications: NotificationsService,
    private readonly exchangeRate: ExchangeRateService,
  ) { }

  async create(userId: string, dto: CreateTransactionDto) {
    const account = await this.prisma.account.findUnique({
      where: { id: dto.accountId },
      include: { user: { select: { fullName: true } } },
    });

    if (!account) throw new NotFoundException('Account not found');
    if (account.userId !== userId) throw new ForbiddenException('Access denied');

    const isDebit =
      dto.type === 'WITHDRAWAL' ||
      dto.type === 'TRANSFER' ||
      dto.type === 'SERVICE_PAYMENT';

    if (isDebit && Number(account.balance) < dto.amount) {
      throw new BadRequestException('Insufficient balance');
    }

    if (isDebit && account.transactionLimit !== null && dto.amount > Number(account.transactionLimit)) {
      throw new BadRequestException(`Limit tranzaksyon an depase limit ou te fikse a (${account.transactionLimit}).`);
    }

    const balanceDelta = isDebit ? -dto.amount : dto.amount;

    const [transaction] = await this.prisma.$transaction([
      this.prisma.transaction.create({
        data: {
          accountId: dto.accountId,
          type: dto.type,
          amount: dto.amount,
          description: dto.description,
          status: dto.status ?? 'COMPLETED',
        },
      }),
      this.prisma.account.update({
        where: { id: dto.accountId },
        data: { balance: { increment: balanceDelta } },
      }),
    ]);

    // Fire push + save notification (non-blocking)
    const formatted = Number(dto.amount).toLocaleString('en-US', {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    });
    const currency = account.currency;
    const label = TYPE_LABELS[dto.type] ?? dto.type;
    const sign = isDebit ? '-' : '+';
    const title = `${label} ${sign}${currency} ${formatted}`;
    const message = `Kont ${account.accountNumber} • ${dto.description ?? ''}`;

    this.notifications
      .notify(userId, title, message, 'TRANSACTION', {
        type: 'TRANSACTION',
        transactionId: transaction.id,
        transactionType: dto.type,
        amount: dto.amount,
        currency,
        description: dto.description,
      })
      .catch((err) =>
        console.warn('[TransactionsService] Notification failed:', err),
      );

    return transaction;
  }

  async transfer(userId: string, dto: TransferDto) {
    const [fromAccount, toAccount] = await Promise.all([
      this.prisma.account.findUnique({
        where: { id: dto.fromAccountId },
        include: { user: { select: { fullName: true } } },
      }),
      this.prisma.account.findUnique({
        where: { id: dto.toAccountId },
        include: { user: { select: { fullName: true } } },
      }),
    ]);

    if (!fromAccount) throw new NotFoundException('Source account not found');
    if (!toAccount) throw new NotFoundException('Destination account not found');
    if (fromAccount.userId !== userId) throw new ForbiddenException('Access denied');
    if (fromAccount.id === toAccount.id)
      throw new BadRequestException('Source and destination must be different accounts');
    
    if (fromAccount.type === 'BUSINESS' && toAccount.userId === fromAccount.userId) {
      throw new BadRequestException('A business account cannot perform a payment to accounts owned by the same merchant');
    }

    if (fromAccount.type === 'BUSINESS' && toAccount.type !== 'BUSINESS') {
      throw new BadRequestException('Yon kont biznis ka voye kòb bay yon kont biznis sèlman (Business accounts can only transfer to other business accounts)');
    }

    const isPeerTransfer = toAccount.type !== 'BUSINESS' && fromAccount.userId !== toAccount.userId;
    let transferFeeAmount = 0;
    if (isPeerTransfer) {
      const feeTier = await this.prisma.transferFeeTier.findFirst({
        where: {
          minAmount: { lte: dto.amount },
          OR: [
            { maxAmount: null },
            { maxAmount: { gte: dto.amount } },
          ],
        },
        orderBy: { minAmount: 'asc' },
      });
      if (feeTier && Number(feeTier.fee) > 0) {
        transferFeeAmount = Number(feeTier.fee);
      }
    }

    if (Number(fromAccount.balance) < dto.amount + transferFeeAmount)
      throw new BadRequestException('Insufficient balance');

    if (fromAccount.transactionLimit !== null && dto.amount > Number(fromAccount.transactionLimit)) {
      throw new BadRequestException(`Limit tranzaksyon an depase limit ou te fikse a (${fromAccount.transactionLimit}).`);
    }

    const fromCurrency = fromAccount.currency;
    const toCurrency = toAccount.currency;

    let toAmount = dto.amount;
    let rateUsed: { vente: number; achat: number } | null = null;

    if (fromCurrency !== toCurrency) {
      const rate = await this.exchangeRate.getCurrent();
      rateUsed = { vente: Number(rate.vente), achat: Number(rate.achat) };

      if (fromCurrency === 'USD' && toCurrency === 'HTG') {
        // Bank buys USD: use achat
        toAmount = dto.amount * rateUsed.achat;
      } else if (fromCurrency === 'HTG' && toCurrency === 'USD') {
        // Bank sells USD: use vente
        toAmount = dto.amount / rateUsed.vente;
      }

      // Explicitly round to 2 decimal places to match database precision
      toAmount = Math.round(toAmount * 100) / 100;
    }

    const isBillPayment = toAccount.type === 'BUSINESS';
    const transactionType = isBillPayment ? 'BILL_PAYMENT' : 'TRANSFER';

    const senderName = fromAccount.user.fullName;
    const recipientName = toAccount.name || toAccount.user.fullName;
    const crossCurrencyNote = fromCurrency !== toCurrency ? ` (${fromCurrency}→${toCurrency})` : '';
    const noteSuffix = dto.description ? ` • ${dto.description}` : '';

    const senderDescription = isBillPayment
      ? `Bill payment to ${recipientName}${crossCurrencyNote}${noteSuffix}`
      : `To ${recipientName}${crossCurrencyNote}${noteSuffix}`;
      
    const recipientDescription = isBillPayment
      ? `Bill payment from ${senderName}${crossCurrencyNote}${noteSuffix}`
      : `From ${senderName}${crossCurrencyNote}${noteSuffix}`;

    let profitAmount = 0;
    if (fromCurrency !== toCurrency && rateUsed) {
      const ref = Number((await this.exchangeRate.getCurrent()).reference);
      if (fromCurrency === 'USD') {
        // USD -> HTG (Bank buys USD)
        profitAmount = dto.amount * (ref - rateUsed.achat);
      } else {
        // HTG -> USD (Bank sells USD)
        const usdEquivalent = dto.amount / rateUsed.vente;
        profitAmount = usdEquivalent * (rateUsed.vente - ref);
      }
      profitAmount = Math.round(profitAmount * 100) / 100;
    }

    const [senderTx] = await this.prisma.$transaction([
      this.prisma.transaction.create({
        data: {
          accountId: dto.fromAccountId,
          type: toAccount.type === 'BUSINESS' ? 'BILL_PAYMENT' : 'TRANSFER',
          amount: -dto.amount,
          description: senderDescription,
          status: 'COMPLETED',
        },
      }),
      this.prisma.account.update({
        where: { id: dto.fromAccountId },
        data: { balance: { decrement: dto.amount + transferFeeAmount } },
      }),
      this.prisma.transaction.create({
        data: {
          accountId: dto.toAccountId,
          type: toAccount.type === 'BUSINESS' ? 'BILL_PAYMENT' : 'TRANSFER',
          amount: toAmount,
          description: recipientDescription,
          status: 'COMPLETED',
        },
      }),
      this.prisma.account.update({
        where: { id: dto.toAccountId },
        data: { balance: { increment: toAmount } },
      }),
      ...(transferFeeAmount > 0 ? [
        this.prisma.transaction.create({
          data: {
            accountId: dto.fromAccountId,
            type: 'TRANSFER',
            amount: -transferFeeAmount,
            description: `Frè transfert P2P`,
            status: 'COMPLETED',
          },
        }),
      ] : []),
    ]);

    // Record exchange rate profit if any
    if (profitAmount > 0) {
      await this.prisma.basket.create({
        data: {
          transactionId: senderTx.id,
          amount: profitAmount,
          description: `Profit from ${fromCurrency}➔${toCurrency} transfer`,
        },
      }).catch(err => console.warn('[TransactionsService] Failed to record profit:', err));
    }

    // Record P2P transfer fee as profit
    if (transferFeeAmount > 0) {
      await this.prisma.basket.create({
        data: {
          transactionId: senderTx.id,
          amount: transferFeeAmount,
          description: `Frè transfert P2P • ${senderName} (${fromAccount.accountNumber}) → ${recipientName} (${toAccount.accountNumber}) • ${fromCurrency} ${dto.amount.toLocaleString('en-US', { minimumFractionDigits: 2 })}`,
        },
      }).catch(err => console.warn('[TransactionsService] Failed to record transfer fee profit:', err));
    }

    const fmtFrom = dto.amount.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
    const fmtTo = toAmount.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

    // Sender notification
    const senderTitle = isBillPayment
      ? `Bill Payment`
      : `You sent ${fromCurrency} ${fmtFrom}`;
    const senderMsg = isBillPayment
      ? `Payment of ${fromCurrency} ${fmtFrom} to ${recipientName} was successful.`
      : (fromCurrency !== toCurrency
          ? `To ${recipientName} • ${toCurrency} ${fmtTo} • Account ${toAccount.accountNumber}`
          : `To ${recipientName} • Account ${toAccount.accountNumber}`);

    this.notifications
      .notify(userId, senderTitle, senderMsg, 'TRANSACTION', {
        type: 'TRANSACTION',
        transactionType,
        fromAmount: dto.amount,
        toAmount,
        fromCurrency,
        toCurrency,
        rate: rateUsed,
      })
      .catch(() => { });

    // Recipient notification
    const recipientTitle = isBillPayment
      ? `Payment received`
      : `You received ${toCurrency} ${fmtTo}`;
    const recipientMsg = isBillPayment
      ? `You received a payment of ${toCurrency} ${fmtTo} from ${senderName}.`
      : `From ${senderName} • Account ${toAccount.accountNumber}`;

    this.notifications
      .notify(toAccount.userId, recipientTitle, recipientMsg, 'TRANSACTION', {
        type: 'TRANSACTION',
        transactionType,
        fromAmount: dto.amount,
        toAmount,
        fromCurrency,
        toCurrency,
        rate: rateUsed,
      })
      .catch(() => { });

    return {
      fromAmount: dto.amount,
      fromCurrency,
      toAmount,
      toCurrency,
      rate: rateUsed,
      description: senderDescription,
      transferFee: transferFeeAmount,
    };
  }

  async scheduleTransfer(userId: string, dto: { fromAccountId: string; toAccountId: string; amount: number; description?: string; scheduledDate: string }) {
    const [fromAccount, toAccount] = await Promise.all([
      this.prisma.account.findUnique({
        where: { id: dto.fromAccountId },
        include: { user: { select: { fullName: true } } },
      }),
      this.prisma.account.findUnique({
        where: { id: dto.toAccountId },
        include: { user: { select: { fullName: true } } },
      }),
    ]);

    if (!fromAccount) throw new NotFoundException('Source account not found');
    if (!toAccount) throw new NotFoundException('Destination account not found');
    if (fromAccount.userId !== userId) throw new ForbiddenException('Access denied');
    if (fromAccount.id === toAccount.id)
      throw new BadRequestException('Source and destination must be different accounts');

    if (fromAccount.type === 'BUSINESS' && toAccount.type !== 'BUSINESS') {
      throw new BadRequestException('Yon kont biznis ka voye kòb bay yon kont biznis sèlman (Business accounts can only transfer to other business accounts)');
    }

    if (Number(fromAccount.balance) < dto.amount) {
      throw new BadRequestException('Insufficient balance');
    }

    if (fromAccount.transactionLimit !== null && dto.amount > Number(fromAccount.transactionLimit)) {
      throw new BadRequestException(`Limit tranzaksyon an depase limit ou te fikse a (${fromAccount.transactionLimit}).`);
    }

    const date = new Date(dto.scheduledDate);
    if (date <= new Date()) {
      throw new BadRequestException('Scheduled date must be in the future');
    }

    const crossCurrencyNote = fromAccount.currency !== toAccount.currency ? ` (${fromAccount.currency}→${toAccount.currency})` : '';
    const noteSuffix = dto.description ? ` • ${dto.description}` : '';
    const senderName = toAccount.name || toAccount.user.fullName;
    const senderDescription = `[Planifié] Bay ${senderName}${crossCurrencyNote}${noteSuffix} ||to:${dto.toAccountId}||`;

    const isBillPayment = toAccount.type === 'BUSINESS';
    const tx = await this.prisma.$transaction(async (txPrisma) => {
      // Decrement sender balance immediately
      await txPrisma.account.update({
        where: { id: dto.fromAccountId },
        data: { balance: { decrement: dto.amount } },
      });

      // Create pending transaction
      return txPrisma.transaction.create({
        data: {
          accountId: dto.fromAccountId,
          type: isBillPayment ? 'BILL_PAYMENT' : 'TRANSFER',
          amount: -dto.amount,
          description: senderDescription,
          status: 'PENDING',
          date,
        },
      });
    });

    return tx;
  }

  async findAllByUser(userId: string, options?: { skip?: number; take?: number }) {
    const accounts = await this.prisma.account.findMany({
      where: { userId },
      select: { id: true },
    });

    const accountIds = accounts.map((a) => a.id);

    return this.prisma.transaction.findMany({
      where: { accountId: { in: accountIds } },
      orderBy: { date: 'desc' },
      skip: options?.skip ?? 0,
      take: options?.take ?? 50,
      include: { account: { select: { accountNumber: true, currency: true, type: true } } },
    });
  }

  async findAllByAccount(
    accountId: string,
    userId: string,
    options?: { skip?: number; take?: number },
  ) {
    const account = await this.prisma.account.findUnique({ where: { id: accountId } });

    if (!account) throw new NotFoundException('Account not found');
    if (account.userId !== userId) throw new ForbiddenException('Access denied');

    return this.prisma.transaction.findMany({
      where: { accountId },
      orderBy: { date: 'desc' },
      skip: options?.skip ?? 0,
      take: options?.take ?? 50,
    });
  }

  async findOne(id: string, userId: string) {
    const transaction = await this.prisma.transaction.findUnique({
      where: { id },
      include: { account: true },
    });

    if (!transaction) throw new NotFoundException('Transaction not found');
    if (transaction.account.userId !== userId)
      throw new ForbiddenException('Access denied');

    return transaction;
  }

  async cancelScheduledTransfer(userId: string, transactionId: string) {
    const tx = await this.prisma.transaction.findUnique({
      where: { id: transactionId },
      include: { account: true },
    });

    if (!tx) throw new NotFoundException('Transaction not found');
    if (tx.account.userId !== userId) throw new ForbiddenException('Access denied');
    if (tx.status !== 'PENDING') {
      throw new BadRequestException('Only pending transactions can be cancelled');
    }

    const amount = Math.abs(Number(tx.amount));

    return this.prisma.$transaction(async (txPrisma) => {
      // Refund the sender's balance
      await txPrisma.account.update({
        where: { id: tx.accountId },
        data: { balance: { increment: amount } },
      });

      // Update transaction status to CANCELLED
      return txPrisma.transaction.update({
        where: { id: transactionId },
        data: { status: 'CANCELLED' },
      });
    });
  }

  async findAll(options?: { skip?: number; take?: number }) {
    return this.prisma.transaction.findMany({
      orderBy: { date: 'desc' },
      skip: options?.skip ?? 0,
      take: options?.take ?? 100,
      include: {
        account: { select: { accountNumber: true, currency: true, userId: true } },
      },
    });
  }
}
