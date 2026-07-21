import {
  Injectable,
  NotFoundException,
  BadRequestException,
  ForbiddenException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';

import { PrismaService } from '../../prisma/prisma.service';
import { DEFAULT_CONTENT } from '../../legal/legal.controller';
import { NotificationsService } from '../../notifications/notifications.service';
import { ExchangeRateService } from '../../exchange-rate/exchange-rate.service';
import {
  Currency,
  TransactionType,
  TransactionStatus,
  NotificationType,
  AccountType,
} from '../../generated/client/enums';

import {
  CreditAccountDto,
  DebitAccountDto,
  RequestWithdrawalDto,
  AgisaReportingQueryDto,
  AgisaUserTransactionsQueryDto,
  AgisaUsersQueryDto,
  FINTECH_MIN_AMOUNTS,
  RequestDepositOtpDto,
} from './dto/agisa.dto';
import { EmailService } from '../../email/email.service';
import { GlobalChangeService } from '../../global-change/global-change.service';

/**
 * Sèvis entegrasyon ant ZoneCash backend ak Agisa back-office.
 *
 * Responsabilite:
 *  - Ekspoze done pou Agisa (lookup kont, lis kliyan, rapò, eks.)
 *  - Aplike kredi nan kont kliyan lè Agisa Seller fè depo
 *  - Voye webhook bay Agisa lè kliyan deklanche yon retrè
 *  - Voye push notif sou tranzaksyon entègre yo
 */
@Injectable()
export class AgisaIntegrationService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly configService: ConfigService,
    private readonly notifications: NotificationsService,
    private readonly exchangeRate: ExchangeRateService,
    private readonly emailService: EmailService,
    private readonly globalChangeService: GlobalChangeService,
  ) { }

  // ---------------------------------------------------------------
  // Helpers
  // ---------------------------------------------------------------

  private validateMinAmount(amount: number, currency: Currency) {
    const min = FINTECH_MIN_AMOUNTS[currency];
    if (amount < min) {
      throw new BadRequestException(
        `Montan minimòm pou ${currency} se ${min}.`,
      );
    }
  }

  private getAgisaConfig() {
    const baseUrl = this.configService.get<string>('AGISA_API_URL');
    const apiKey = this.configService.get<string>('AGISA_API_KEY');
    if (!baseUrl || !apiKey) {
      throw new BadRequestException(
        'Konfigirasyon Agisa enkonplè (AGISA_API_URL / AGISA_API_KEY).',
      );
    }
    return { baseUrl, apiKey };
  }

  // ---------------------------------------------------------------
  // Lookup kont (Agisa rele anvan depo)
  // ---------------------------------------------------------------

  async lookupAccount(accountNumber: string) {
    const account = await this.prisma.account.findUnique({
      where: { accountNumber },
      include: { user: { select: { id: true, fullName: true, phone: true, isActive: true } } },
    });
    if (!account) {
      throw new NotFoundException('Kont ZoneCash sa pa egziste.');
    }
    return {
      id: account.id,
      userId: account.userId,
      accountNumber: account.accountNumber,
      type: account.type,
      currency: account.currency,
      balance: Number(account.balance),
      ownerName: account.user?.fullName,
      ownerPhone: account.user?.phone,
      isActive: account.user?.isActive,
    };
  }

  // ---------------------------------------------------------------
  // Lookup Ajan (ZoneCash kliyan rele pou konnen kote l ap tire kòb)
  // ---------------------------------------------------------------

  async lookupAgent(sellerCode: string) {
    const { baseUrl, apiKey } = this.getAgisaConfig();
    try {
      const res = await fetch(
        `${baseUrl}/integrations/fintech/lookup/agent/${sellerCode}`,
        {
          method: 'GET',
          headers: {
            'X-API-KEY': apiKey,
          },
        },
      );

      if (!res.ok) {
        if (res.status === 404) {
          throw new NotFoundException('Ajan sa pa egziste oswa li pa lye ak ZoneCash.');
        }
        throw new BadRequestException('Echèk pou jwenn enfòmasyon ajan an.');
      }

      const data = await res.json();
      return {
        sellerCode: data.code || sellerCode,
        sellerName: data.name || 'Unknown Agent',
        shopName: data.shopName || 'ZoneCash Point',
        location: data.location,
      };
    } catch (error) {
      if (error instanceof NotFoundException) throw error;
      throw new BadRequestException('Koneksyon ak sèvis Agisa a echwe.');
    }
  }

  // ---------------------------------------------------------------
  // Kredite kont (Agisa Seller fè depo)
  // ---------------------------------------------------------------

  async requestDepositOtp(dto: RequestDepositOtpDto) {
    const account = await this.prisma.account.findUnique({
      where: { accountNumber: dto.accountNumber },
      include: { user: true },
    });

    if (!account) {
      throw new NotFoundException('Kont ZoneCash sa pa egziste.');
    }

    const otp = Math.floor(100000 + Math.random() * 900000).toString();
    const expiresAt = new Date();
    expiresAt.setMinutes(expiresAt.getMinutes() + 2);

    // Kreye yon PENDING transaction pou kliyan ka wè li imedyatman
    const pendingDescription = dto.description
      || `Depo PENDING – Ajan ${dto.sellerCode ?? 'Agisa'}`;

    const pendingTx = await this.prisma.transaction.create({
      data: {
        accountId: account.id,
        type: TransactionType.DEPOSIT,
        amount: dto.amount,          // montran brut (anvan frè/konvèsyon)
        status: TransactionStatus.PENDING,
        description: pendingDescription,
      },
    });

    console.log(`[AgisaService] CREATED PENDING TX: ${pendingTx.id} for Account: ${account.id} (${account.accountNumber})`);

    // Sove OTP + ID tranzaksyon PENDING a sou User la
    await this.prisma.user.update({
      where: { id: account.userId },
      data: {
        depositOtp: otp,
        depositOtpExpires: expiresAt,
        depositOtpTxId: pendingTx.id,   // champ sa dwe egziste nan schema a
      },
    });

    // Push — inclure otp + amount + pendingTxId pou app la
    await this.notifications.sendPushToUser(
      account.userId,
      'Deposit Confirmation Code',
      `Your agent is waiting for your code. Deposit: ${dto.amount} ${dto.currency ?? 'HTG'}. Your code: ${otp}`,
      { type: 'DEPOSIT_OTP', otp, amount: dto.amount, currency: dto.currency ?? 'HTG', pendingTxId: pendingTx.id },
    );

    // Voye OTP pa Email
    if (account.user.email) {
      try {
        await this.emailService.sendDepositOtpEmail(
          account.user.email,
          account.user.fullName,
          otp,
          dto.amount,
          'HTG',
        );
      } catch (e) {
        console.warn('[AgisaIntegration] Could not send deposit OTP email:', e);
      }
    }

    // Voye notif in-app PENDING pou kliyan wè tout suite
    await this.notifications.notify(
      account.userId,
      `Pending Deposit +${dto.currency ?? 'HTG'} ${Number(dto.amount).toFixed(2)}`,
      `Agent ${dto.sellerCode ?? '?'} is waiting for your confirmation. Account ${dto.accountNumber}`,
      NotificationType.TRANSACTION,
      {
        accountNumber: dto.accountNumber,
        transactionId: pendingTx.id,
        transactionType: 'DEPOSIT',
        amount: dto.amount,
        currency: dto.currency ?? 'HTG',
        sellerCode: dto.sellerCode,
        status: 'PENDING',
      },
    ).catch(() => { });

    return { message: 'OTP sent successfully', pendingTxId: pendingTx.id };
  }

  async cancelDepositOtp(dto: RequestDepositOtpDto & { sellerCode?: string }) {
    console.log(`[AgisaService] CANCEL REQUEST RECEIVED:`, JSON.stringify(dto));

    const account = await this.prisma.account.findUnique({
      where: { accountNumber: dto.accountNumber },
      include: { user: true },
    });

    if (!account) {
      console.error(`[AgisaService] Account not found: ${dto.accountNumber}`);
      throw new NotFoundException('Kont sa pa egziste nan ZoneCash.');
    }

    const user = account.user as any;
    const pendingTxId = user?.depositOtpTxId;

    console.log(`[AgisaService] Found account ID: ${account.id}. User pendingTxId: ${pendingTxId}`);

    // Nou anile tout tranzaksyon PENDING ki sou kont sa (sekirite si ID a ta manke)
    const updateResult = await this.prisma.transaction.updateMany({
      where: {
        OR: [
          ...(pendingTxId ? [{ id: pendingTxId }] : []),
          {
            accountId: account.id,
            status: TransactionStatus.PENDING,
            type: TransactionType.DEPOSIT,
          },
        ],
      },
      data: { status: TransactionStatus.CANCELLED },
    });

    console.log(`[AgisaService] Cancelled ${updateResult.count} transactions in DB.`);

    // Netwaye tout trace OTP sou User la
    await this.prisma.user.update({
      where: { id: account.userId },
      data: {
        depositOtp: null,
        depositOtpExpires: null,
        depositOtpTxId: null,
      },
    });

    // Notifye app la
    try {
      await this.notifications.notify(
        account.userId,
        'Deposit Cancelled',
        `The deposit of ${account.currency} ${dto.amount} has been cancelled by the agent.`,
        NotificationType.TRANSACTION,
        {
          type: 'TRANSACTION',
          status: 'CANCELLED',
          transactionId: pendingTxId,
          amount: dto.amount,
          currency: account.currency,
          accountNumber: account.accountNumber,
          closeModal: true,
        },
      );
    } catch (err) {
      console.error('[AgisaService] Notification failed on cancel:', err);
    }

    return {
      message: 'Deposit cancelled successfully',
      cancelledCount: updateResult.count,
    };
  }

  async creditAccount(dto: CreditAccountDto) {
    this.validateMinAmount(dto.amount, dto.currency);

    const account = await this.prisma.account.findUnique({
      where: { accountNumber: dto.accountNumber },
      include: { user: true },
    });
    if (!account) {
      throw new NotFoundException('Kont ZoneCash sa pa egziste.');
    }
    if (account.currency !== dto.currency) {
      throw new BadRequestException(
        `Devis kont la (${account.currency}) pa matche ak devis depo a (${dto.currency}).`,
      );
    }

    const user = await this.prisma.user.findUnique({ where: { id: account.userId } }) as any;

    let feeAmount = 0;

    if (dto.isRemote) {
      const feeConfig = await this.prisma.remoteDepositFee.findFirst({
        orderBy: { createdAt: 'desc' },
      });
      if (feeConfig) {
        if (feeConfig.type === 'PERCENTAGE') {
          feeAmount = Number(dto.amount) * (Number(feeConfig.value) / 100);
        } else {
          feeAmount = Number(feeConfig.value);
        }
      } else {
        const feeFromConfig = this.configService.get<string>('ZONE_CASH_REMOTE_FEE');
        feeAmount = feeFromConfig ? Number(feeFromConfig) : 50;
      }
    } else {
      if (!dto.otpCode) {
        throw new BadRequestException('Kòd OTP obligatwa pou depo ki fèt sou plas.');
      }
      if (!user || user.depositOtp !== dto.otpCode) {
        throw new BadRequestException('Kòd OTP sa pa bon.');
      }
      if (!user.depositOtpExpires || new Date() > new Date(user.depositOtpExpires)) {
        throw new BadRequestException('Kòd OTP sa ekspire. Tanpri mande yon lòt.');
      }

      // Clear OTP
      await this.prisma.user.update({
        where: { id: user.id },
        data: { depositOtp: null, depositOtpExpires: null, depositOtpTxId: null },
      });
    }

    const description =
      dto.description ||
      `Depo soti Agisa Seller: ${dto.sellerName} (${dto.sellerCode}) - Kliyan: ${account.user.fullName}`;

    let finalAmount = dto.amount;
    let rateApplied: number | null = null;

    if (account.currency !== dto.currency) {
      const rate = await this.exchangeRate.getCurrent();
      if (dto.currency === 'USD' && account.currency === 'HTG') {
        rateApplied = Number(rate.achat);
        finalAmount = dto.amount * rateApplied;
      } else if (dto.currency === 'HTG' && account.currency === 'USD') {
        rateApplied = Number(rate.vente);
        finalAmount = dto.amount / rateApplied;
      }
      // Round to 2 decimal places to match database precision
      finalAmount = Math.round(finalAmount * 100) / 100;
    }

    let profitAmount = 0;
    if (rateApplied && account.currency !== dto.currency) {
      const ref = Number((await this.exchangeRate.getCurrent()).reference);
      if (dto.currency === 'USD' && account.currency === 'HTG') {
        // Bank buys USD
        profitAmount = dto.amount * (ref - rateApplied);
      } else if (dto.currency === 'HTG' && account.currency === 'USD') {
        // Bank sells USD
        profitAmount = (dto.amount / rateApplied) * (rateApplied - ref);
      }
      profitAmount = Math.round(profitAmount * 100) / 100;
    }

    let netFinalAmount = finalAmount;
    if (feeAmount > 0) {
      netFinalAmount = finalAmount - feeAmount;
      if (netFinalAmount <= 0) {
        throw new BadRequestException(`Kantite depo a twò piti pou kouvri frè tranzaksyon an (${feeAmount}).`);
      }
    }

    // Jwenn PENDING tx si li egziste (kreye nan requestDepositOtp)
    const pendingTxId: string | null = user.depositOtpTxId ?? null;

    const result = await this.prisma.$transaction(async (tx) => {
      const updatedAccount = await tx.account.update({
        where: { id: account.id },
        data: { balance: { increment: netFinalAmount } },
      });

      const finalDesc = rateApplied
        ? `${description} (Conv: ${dto.currency}➔${account.currency} @ ${rateApplied})${dto.isRemote ? ' - Adistans' : ''}`
        : `${description}${dto.isRemote ? ' - Adistans' : ''}`;

      let transaction: any;

      if (pendingTxId) {
        // Mete PENDING tx a COMPLETED + mete ajou montan net la
        transaction = await tx.transaction.update({
          where: { id: pendingTxId },
          data: {
            amount: netFinalAmount,
            status: TransactionStatus.COMPLETED,
            description: finalDesc,
          },
        });
      } else {
        // Fòl nou kreye yon nouvo tx si pa gen PENDING (cas rare: depo adistans)
        transaction = await tx.transaction.create({
          data: {
            accountId: account.id,
            type: TransactionType.DEPOSIT,
            amount: netFinalAmount,
            status: TransactionStatus.COMPLETED,
            description: finalDesc,
          },
        });
      }

      if (feeAmount > 0) {
        const feeTx = await tx.transaction.create({
          data: {
            accountId: account.id,
            type: TransactionType.SERVICE_PAYMENT,
            amount: feeAmount,
            status: TransactionStatus.COMPLETED,
            description: 'Frè: ZoneCash for Others',
          },
        });

        await tx.basket.create({
          data: {
            transactionId: feeTx.id,
            amount: feeAmount,
            currency: account.currency,
            description: 'Frè depo adistans (ZoneCash for Others)',
          },
        });
      }

      return { updatedAccount, transaction };
    });

    // Record profit if any
    if (profitAmount > 0) {
      await this.prisma.basket.create({
        data: {
          transactionId: result.transaction.id,
          amount: profitAmount,
          description: `Profit from Agisa ${dto.currency}➔${account.currency} deposit - Kliyan: ${account.user.fullName}`,
        },
      }).catch(err => console.warn('[AgisaIntegration] Failed to record profit:', err));
    }

    // Push notifikasyon COMPLETED
    this.notifications.notify(
      account.userId,
      `Deposit +${account.currency} ${netFinalAmount.toFixed(2)}`,
      `Account ${dto.accountNumber} • Deposit from agent ${dto.sellerCode}${dto.isRemote ? ' (Remote)' : ''}`,
      NotificationType.TRANSACTION,
      {
        accountNumber: dto.accountNumber,
        transactionId: result.transaction.id,
        transactionType: 'DEPOSIT',
        amount: netFinalAmount,
        currency: account.currency,
        sellerCode: dto.sellerCode,
        status: 'COMPLETED',
      },
    ).catch(err => console.warn('[AgisaIntegration] Notify on credit failed:', err));

    return {
      ok: true,
      transactionId: result.transaction.id,
      accountNumber: dto.accountNumber,
      newBalance: Number(result.updatedAccount.balance),
    };
  }

  // ---------------------------------------------------------------
  // Debite kont (rare — pi byen sèvi ak request-withdrawal)
  // ---------------------------------------------------------------

  async debitAccount(dto: DebitAccountDto) {
    this.validateMinAmount(dto.amount, dto.currency);

    const account = await this.prisma.account.findUnique({
      where: { accountNumber: dto.accountNumber },
    });
    if (!account) {
      throw new NotFoundException('Kont ZoneCash sa pa egziste.');
    }
    if (account.currency !== dto.currency) {
      throw new BadRequestException(
        `Devis kont la (${account.currency}) pa matche ak devis retrè a (${dto.currency}).`,
      );
    }
    if (Number(account.balance) < dto.amount) {
      throw new BadRequestException('Balans kont la pa sifizan.');
    }

    const description =
      dto.description || `Retrè konfime via Agisa Seller ${dto.sellerCode}`;

    const result = await this.prisma.$transaction(async (tx) => {
      const updatedAccount = await tx.account.update({
        where: { id: account.id },
        data: { balance: { decrement: dto.amount } },
      });

      const transaction = await tx.transaction.create({
        data: {
          accountId: account.id,
          type: TransactionType.SERVICE_PAYMENT,
          amount: -dto.amount,
          status: TransactionStatus.COMPLETED,
          description,
        },
      });

      return { updatedAccount, transaction };
    });

    try {
      await this.notifications.notify(
        account.userId,
        description,
        `Kont ${account.accountNumber} • -${dto.currency} ${Number(dto.amount).toFixed(2)}`,
        NotificationType.TRANSACTION,
        {
          accountNumber: dto.accountNumber,
          transactionId: result.transaction.id,
          source: 'agisa-seller',
          sellerCode: dto.sellerCode,
        },
      );
    } catch (err) {
      console.warn('[AgisaIntegration] Notify on debit failed:', err);
    }

    return {
      ok: true,
      transactionId: result.transaction.id,
      accountNumber: dto.accountNumber,
      newBalance: Number(result.updatedAccount.balance),
    };
  }

  // ---------------------------------------------------------------
  // Mobile triggers cash-out (ZoneCash → Agisa webhook)
  // ---------------------------------------------------------------

  async requestWithdrawal(userId: string, dto: RequestWithdrawalDto) {
    this.validateMinAmount(dto.amount, dto.currency);

    const account = await this.prisma.account.findUnique({
      where: { accountNumber: dto.accountNumber },
      include: { user: true },
    });
    if (!account) {
      throw new NotFoundException('Kont ZoneCash sa pa egziste.');
    }
    if (account.userId !== userId) {
      throw new ForbiddenException('Kont sa pa pou ou.');
    }
    if (account.currency !== dto.currency) {
      throw new BadRequestException(
        `Devis kont la (${account.currency}) pa matche ak devis retrè a (${dto.currency}).`,
      );
    }
    if (Number(account.balance) < dto.amount) {
      throw new BadRequestException('Balans kont la pa sifizan.');
    }

    // Kalkile frè retrè selon barèm tari yo
    const htgAmount = dto.currency === 'HTG'
      ? dto.amount
      : dto.amount * (await this.exchangeRate.getCurrent().then(r => Number(r.achat)));

    const feeTier = await this.prisma.withdrawalFeeTier.findFirst({
      where: {
        minAmount: { lte: htgAmount },
        OR: [
          { maxAmount: null },
          { maxAmount: { gte: htgAmount } },
        ],
      },
      orderBy: { minAmount: 'asc' },
    });

    const feeAmount = feeTier ? Number(feeTier.fee) : 0;
    const totalDeduct = dto.amount + (dto.currency === 'HTG' ? feeAmount : 0);

    if (Number(account.balance) < totalDeduct) {
      throw new BadRequestException('Balans kont la pa sifizan pou kouvri retrè a ak frè yo.');
    }

    // 1) Debite kont la (montannen + frè) atomikman
    const pending = await this.prisma.$transaction(async (tx) => {
      await tx.account.update({
        where: { id: account.id },
        data: { balance: { decrement: totalDeduct } },
      });

      const withdrawalTx = await tx.transaction.create({
        data: {
          accountId: account.id,
          type: TransactionType.WITHDRAWAL,
          amount: -dto.amount,
          status: TransactionStatus.PENDING,
          description:
            dto.description ||
            `Demand retrè nan men Seller ${dto.sellerCode} (Kliyan: ${account.user.fullName})`,
        },
      });

      // Kreye tranzaksyon frè + basket si gen frè
      if (feeAmount > 0) {
        const feeTx = await tx.transaction.create({
          data: {
            accountId: account.id,
            type: TransactionType.SERVICE_PAYMENT,
            amount: -feeAmount,
            status: TransactionStatus.COMPLETED,
            description: `Frè retrè ZoneCash — Seller ${dto.sellerCode}`,
          },
        });
        await tx.basket.create({
          data: {
            transactionId: feeTx.id,
            amount: feeAmount,
            currency: account.currency,
            description: `Frè retrè kliyan ${account.user.fullName} (Kont: ${dto.accountNumber})`,
          },
        });
      }

      return withdrawalTx;
    });

    // 2) Voye webhook bay Agisa (fetch native — pa gen depandans sou axios)
    const { baseUrl, apiKey } = this.getAgisaConfig();
    let webhookOk = false;
    let webhookErrMsg = '';
    try {
      const res = await fetch(
        `${baseUrl}/integrations/fintech/webhook/withdrawal`,
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'X-API-KEY': apiKey,
          },
          body: JSON.stringify({
            accountNumber: dto.accountNumber,
            amount: dto.amount,
            currency: dto.currency,
            sellerCode: dto.sellerCode,
            externalTxId: pending.id,
            feeAmount,
            description: `Retrè ZoneCash - Kliyan: ${account.user.fullName} (Kont: ${dto.accountNumber})`,
          }),
        },
      );
      webhookOk = res.ok;
      if (!res.ok) {
        webhookErrMsg = await res.text().catch(() => res.statusText);
      }
    } catch (error) {
      webhookErrMsg = (error as Error).message;
    }

    if (!webhookOk) {
      // Si Agisa refize, ranvèse tout (retrè + frè)
      console.error(
        '[AgisaIntegration] Webhook to Agisa failed:',
        webhookErrMsg,
      );
      await this.prisma.$transaction(async (tx) => {
        await tx.account.update({
          where: { id: account.id },
          data: { balance: { increment: totalDeduct } },
        });
        await tx.transaction.update({
          where: { id: pending.id },
          data: { status: TransactionStatus.FAILED },
        });
      });
      throw new BadRequestException(
        'Pa ka pwosese retrè a sou kote Agisa. Operasyon anile.',
      );
    }

    // 3) Make tranzaksyon an konplè
    const completed = await this.prisma.transaction.update({
      where: { id: pending.id },
      data: { status: TransactionStatus.COMPLETED },
    });

    // 4) Push notif
    try {
      await this.notifications.notify(
        userId,
        'Withdrawal Authorized',
        `Go to agent ${dto.sellerCode} to collect ${dto.currency} ${dto.amount.toFixed(2)}.`,
        NotificationType.TRANSACTION,
        {
          accountNumber: dto.accountNumber,
          transactionId: completed.id,
          source: 'agisa-seller',
          sellerCode: dto.sellerCode,
        },
      );
    } catch (err) {
      console.warn('[AgisaIntegration] Notify on withdrawal failed:', err);
    }

    return {
      ok: true,
      transactionId: completed.id,
      accountNumber: dto.accountNumber,
      sellerCode: dto.sellerCode,
    };
  }

  // ---------------------------------------------------------------
  // Reporting / lis (Agisa admin)
  // ---------------------------------------------------------------

  async getUsersList(query: AgisaUsersQueryDto) {
    const page = Number(query.page) || 1;
    const limit = Math.min(Number(query.limit) || 50, 200);
    const skip = (page - 1) * limit;

    const where = query.search
      ? {
        OR: [
          { fullName: { contains: query.search } },
          { email: { contains: query.search } },
          { phone: { contains: query.search } },
        ],
      }
      : {};

    const [items, total] = await Promise.all([
      this.prisma.user.findMany({
        where,
        skip,
        take: limit,
        orderBy: { createdAt: 'desc' },
        select: {
          id: true,
          fullName: true,
          email: true,
          phone: true,
          isActive: true,
          isVerified: true,
          createdAt: true,
        },
      }),
      this.prisma.user.count({ where }),
    ]);

    return { items, total, page, limit };
  }

  async getUserAccounts(userId: string) {
    const accounts = await this.prisma.account.findMany({
      where: { userId },
      orderBy: { currency: 'asc' },
      select: {
        id: true,
        accountNumber: true,
        type: true,
        currency: true,
        balance: true,
      },
    });
    return accounts.map((a) => ({
      ...a,
      balance: Number(a.balance),
    }));
  }

  async getUserTransactions(
    userId: string,
    query: AgisaUserTransactionsQueryDto,
  ) {
    const page = Number(query.page) || 1;
    const limit = Math.min(Number(query.limit) || 50, 200);
    const skip = (page - 1) * limit;

    const where: any = { account: { userId } };
    if (query.accountId) where.accountId = query.accountId;
    if (query.type) where.type = query.type;
    if (query.startDate || query.endDate) {
      where.date = {};
      if (query.startDate) where.date.gte = new Date(query.startDate);
      if (query.endDate) where.date.lte = new Date(query.endDate);
    }

    const [items, total] = await Promise.all([
      this.prisma.transaction.findMany({
        where,
        skip,
        take: limit,
        orderBy: { date: 'desc' },
        include: {
          account: {
            select: { accountNumber: true, currency: true, type: true },
          },
        },
      }),
      this.prisma.transaction.count({ where }),
    ]);

    return { items, total, page, limit };
  }

  async getTotalDeposits(query: AgisaReportingQueryDto) {
    const where: any = { type: TransactionType.DEPOSIT, status: TransactionStatus.COMPLETED };
    if (query.startDate || query.endDate) {
      where.date = {};
      if (query.startDate) where.date.gte = new Date(query.startDate);
      if (query.endDate) where.date.lte = new Date(query.endDate);
    }
    const result = await this.prisma.transaction.aggregate({
      _sum: { amount: true },
      _count: true,
      where,
    });
    return {
      total: Number(result._sum.amount ?? 0),
      count: result._count,
    };
  }

  async getTotalWithdrawals(query: AgisaReportingQueryDto) {
    const where: any = { type: TransactionType.WITHDRAWAL, status: TransactionStatus.COMPLETED };
    if (query.startDate || query.endDate) {
      where.date = {};
      if (query.startDate) where.date.gte = new Date(query.startDate);
      if (query.endDate) where.date.lte = new Date(query.endDate);
    }
    const result = await this.prisma.transaction.aggregate({
      _sum: { amount: true },
      _count: true,
      where,
    });
    // amount yo negatif pou retrè — n ap pran absolut la pou rapò a
    return {
      total: Math.abs(Number(result._sum.amount ?? 0)),
      count: result._count,
    };
  }

  async getTotalUsers(_query: AgisaReportingQueryDto) {
    const totalUsers = await this.prisma.user.count();
    const activeUsers = await this.prisma.user.count({
      where: { isActive: true },
    });
    return { totalUsers, activeUsers };
  }

  async getTotalMoney(_query: AgisaReportingQueryDto) {
    const grouped = await this.prisma.account.groupBy({
      by: ['currency'],
      _sum: { balance: true },
    });
    return grouped.map((g) => ({
      currency: g.currency,
      total: Number(g._sum.balance ?? 0),
    }));
  }

  async getTotalProfits(query: AgisaReportingQueryDto) {
    const where: any = {};
    if (query.startDate || query.endDate) {
      where.createdAt = {};
      if (query.startDate) where.createdAt.gte = new Date(query.startDate);
      if (query.endDate) where.createdAt.lte = new Date(query.endDate);
    }
    const result = await this.prisma.basket.aggregate({
      _sum: { amount: true },
      _count: true,
      where,
    });
    return {
      total: Number(result._sum.amount ?? 0),
      count: result._count,
    };
  }

  async getProfitDetails(query: AgisaReportingQueryDto) {
    const page = Number(query.page) || 1;
    const limit = Math.min(Number(query.limit) || 50, 200);
    const skip = (page - 1) * limit;

    const where: any = {};
    if (query.startDate || query.endDate) {
      where.createdAt = {};
      if (query.startDate) where.createdAt.gte = new Date(query.startDate);
      if (query.endDate) where.createdAt.lte = new Date(query.endDate);
    }

    const [items, total] = await Promise.all([
      this.prisma.basket.findMany({
        where,
        skip,
        take: limit,
        orderBy: { createdAt: 'desc' },
        include: {
          transaction: {
            include: {
              account: {
                select: { accountNumber: true, currency: true, user: { select: { fullName: true } } },
              },
            },
          },
        },
      }),
      this.prisma.basket.count({ where }),
    ]);

    return { items, total, page, limit };
  }

  // ---------------------------------------------------------------
  // Exchange rate (pou Agisa konvèti USD → HTG)
  // ---------------------------------------------------------------

  async getExchangeRate() {
    const rate = await this.prisma.exchangeRate.findFirst({
      orderBy: { createdAt: 'desc' },
    });
    if (!rate) {
      return { vente: 0, achat: 0, reference: 0, updatedAt: null };
    }
    return {
      vente: Number(rate.vente),
      achat: Number(rate.achat),
      reference: Number(rate.reference),
      updatedAt: rate.updatedAt,
    };
  }

  async updateExchangeRate(dto: { vente: number; achat: number; reference: number }) {
    const existing = await this.prisma.exchangeRate.findFirst({
      orderBy: { createdAt: 'desc' },
    });
    if (existing) {
      return this.prisma.exchangeRate.update({
        where: { id: existing.id },
        data: { vente: dto.vente, achat: dto.achat, reference: dto.reference },
      });
    }
    return this.prisma.exchangeRate.create({
      data: { vente: dto.vente, achat: dto.achat, reference: dto.reference },
    });
  }

  // ---------------------------------------------------------------
  // Money Market Basket
  // ---------------------------------------------------------------

  async getGlobalChangeBasket() {
    return this.globalChangeService.getBasket();
  }

  // ---------------------------------------------------------------
  // Money Market Fees
  // ---------------------------------------------------------------

  async getGlobalChangeFees() {
    const setting = await this.prisma.globalChangeSetting.findFirst({
      orderBy: { createdAt: 'desc' },
    });
    if (!setting) {
      return {
        personalFee: 0,
        businessFee: 0,
        personalLimit: 0,
        businessLimit: 0,
        agentCommissionPercentage: 0
      };
    }
    return {
      personalFee: Number(setting.personalFee),
      businessFee: Number(setting.businessFee),
      personalLimit: Number(setting.personalLimit),
      businessLimit: Number(setting.businessLimit),
      agentCommissionPercentage: Number(setting.agentCommissionPercentage || 0),
      updatedAt: setting.updatedAt,
    };
  }

  async updateGlobalChangeFees(dto: {
    personalFee: number;
    businessFee: number;
    personalLimit: number;
    businessLimit: number;
    agentCommissionPercentage: number;
  }) {
    const existing = await this.prisma.globalChangeSetting.findFirst({
      orderBy: { createdAt: 'desc' },
    });
    if (existing) {
      return this.prisma.globalChangeSetting.update({
        where: { id: existing.id },
        data: {
          personalFee: dto.personalFee,
          businessFee: dto.businessFee,
          personalLimit: dto.personalLimit,
          businessLimit: dto.businessLimit,
          agentCommissionPercentage: dto.agentCommissionPercentage
        },
      });
    }
    return this.prisma.globalChangeSetting.create({
      data: {
        personalFee: dto.personalFee,
        businessFee: dto.businessFee,
        personalLimit: dto.personalLimit,
        businessLimit: dto.businessLimit,
        agentCommissionPercentage: dto.agentCommissionPercentage
      },
    });
  }

  async getFintechFees() {
    console.log('[AgisaIntegrationService] getFintechFees called');
    try {
      const feeConfig = await this.prisma.remoteDepositFee.findFirst({
        orderBy: { createdAt: 'desc' },
      });
      console.log('[AgisaIntegrationService] Current fee config:', feeConfig);

      if (!feeConfig) return null;

      const limits = await this.prisma.accountLimit.findMany();

      return {
        remoteDepositFeeValue: feeConfig.value,
        remoteDepositFeeType: feeConfig.type,
        businessAccountFee: feeConfig.businessAccountFee,
        limits: limits.map((l) => ({
          accountType: l.accountType,
          monthlyLimit: Number(l.monthlyLimit),
          transactionLimit: Number(l.transactionLimit),
        })),
      };
    } catch (error) {
      console.error('[AgisaIntegrationService] getFintechFees error:', error);
      throw error;
    }
  }

  async updateFintechFees(dto: {
    remoteDepositFeeValue: number;
    remoteDepositFeeType: string;
    businessAccountFee: number;
    limits?: Array<{
      accountType: AccountType;
      monthlyLimit: number;
      transactionLimit: number;
    }>;
  }) {
    console.log('[AgisaIntegrationService] updateFintechFees called with:', dto);
    try {
      if (dto.limits && dto.limits.length > 0) {
        for (const limit of dto.limits) {
          await this.prisma.accountLimit.upsert({
            where: { accountType: limit.accountType },
            update: {
              monthlyLimit: limit.monthlyLimit,
              transactionLimit: limit.transactionLimit,
            },
            create: {
              accountType: limit.accountType,
              monthlyLimit: limit.monthlyLimit,
              transactionLimit: limit.transactionLimit,
            },
          });
        }
      }

      const existing = await this.prisma.remoteDepositFee.findFirst({
        orderBy: { createdAt: 'desc' },
      });
      if (existing) {
        return await this.prisma.remoteDepositFee.update({
          where: { id: existing.id },
          data: {
            value: dto.remoteDepositFeeValue,
            type: dto.remoteDepositFeeType,
            businessAccountFee: dto.businessAccountFee,
          },
        });
      }
      return await this.prisma.remoteDepositFee.create({
        data: {
          value: dto.remoteDepositFeeValue,
          type: dto.remoteDepositFeeType,
          businessAccountFee: dto.businessAccountFee,
        },
      });
    } catch (error) {
      console.error('[AgisaIntegrationService] updateFintechFees error:', error);
      throw error;
    }
  }

  // ---------------------------------------------------------------
  // Money Market Registrations (Agisa Admin)
  // ---------------------------------------------------------------

  async getGlobalChangeRegistrations() {
    return this.globalChangeService.getAllRegistrations();
  }

  async getGlobalChangeRequests() {
    return this.globalChangeService.getAllRequests();
  }

  async approveGlobalChangeRegistration(id: string) {
    return this.globalChangeService.approveRegistration(id);
  }

  async rejectGlobalChangeRegistration(id: string) {
    return this.globalChangeService.rejectRegistration(id);
  }

  // ---------------------------------------------------------------
  // Business Accounts Validation (Agisa Admin)
  // ---------------------------------------------------------------

  async getPendingBusinessAccounts() {
    return this.prisma.account.findMany({
      where: {
        type: 'BUSINESS',
        status: 'PENDING',
      },
      include: {
        user: {
          select: {
            id: true,
            fullName: true,
            email: true,
            phone: true,
          },
        },
      },
      orderBy: { createdAt: 'desc' },
    });
  }

  async updateAccountStatus(
    id: string,
    status: 'ACTIVE' | 'REJECTED',
    rejectionReason?: string,
    rejectName?: boolean,
    rejectDocument?: boolean,
  ) {
    const account = await this.prisma.account.findUnique({
      where: { id },
      include: { user: true },
    });
    if (!account) {
      throw new NotFoundException('Account not found');
    }

    const updatedAccount = await this.prisma.account.update({
      where: { id },
      data: {
        status,
        rejectionReason: status === 'REJECTED' ? rejectionReason : null,
        rejectName: status === 'REJECTED' ? (rejectName ?? false) : false,
        rejectDocument: status === 'REJECTED' ? (rejectDocument ?? false) : false,
      },
    });

    try {
      if (status === 'ACTIVE') {
        const title = 'Business Account Approved';
        const message = `Your business account "${account.name}" has been approved and is now active.`;
        await this.notifications.notify(account.userId, title, message, 'SYSTEM', {
          accountId: account.id,
          status: 'ACTIVE',
        });
      } else if (status === 'REJECTED') {
        const title = 'Business Account Rejected';
        const reasonStr = rejectionReason ? ` Reason: ${rejectionReason}` : '';
        const message = `Your business account "${account.name}" has been rejected.${reasonStr}`;
        await this.notifications.notify(account.userId, title, message, 'SYSTEM', {
          accountId: account.id,
          status: 'REJECTED',
          rejectionReason: rejectionReason || '',
          rejectName: String(rejectName ?? false),
          rejectDocument: String(rejectDocument ?? false),
        });
      }
    } catch (pushError) {
      console.error('[AgisaIntegrationService] Failed to send push notification:', pushError);
    }

    return updatedAccount;
  }

  // ---------------------------------------------------------------
  // Barèm tari frè retrè (Agisa admin konfigire)
  // ---------------------------------------------------------------

  async getWithdrawalFeeTiers() {
    const tiers = await this.prisma.withdrawalFeeTier.findMany({
      orderBy: { minAmount: 'asc' },
    });
    return tiers.map(t => ({
      id: t.id,
      minAmount: Number(t.minAmount),
      maxAmount: t.maxAmount !== null ? Number(t.maxAmount) : null,
      fee: Number(t.fee),
    }));
  }

  async upsertWithdrawalFeeTiers(tiers: { minAmount: number; maxAmount: number | null; fee: number }[]) {
    await this.prisma.withdrawalFeeTier.deleteMany();
    const created = await this.prisma.$transaction(
      tiers.map(t =>
        this.prisma.withdrawalFeeTier.create({
          data: {
            minAmount: t.minAmount,
            maxAmount: t.maxAmount ?? null,
            fee: t.fee,
          },
        }),
      ),
    );
    return created.map(t => ({
      id: t.id,
      minAmount: Number(t.minAmount),
      maxAmount: t.maxAmount !== null ? Number(t.maxAmount) : null,
      fee: Number(t.fee),
    }));
  }

  // ---------------------------------------------------------------
  // Barèm tari frè depo (Agisa admin konfigire)
  // ---------------------------------------------------------------

  async getDepositFeeTiers() {
    const tiers = await this.prisma.depositFeeTier.findMany({
      orderBy: { minAmount: 'asc' },
    });
    return tiers.map(t => ({
      id: t.id,
      minAmount: Number(t.minAmount),
      maxAmount: t.maxAmount !== null ? Number(t.maxAmount) : null,
      fee: Number(t.fee),
    }));
  }

  async upsertDepositFeeTiers(tiers: { minAmount: number; maxAmount: number | null; fee: number }[]) {
    await this.prisma.depositFeeTier.deleteMany();
    const created = await this.prisma.$transaction(
      tiers.map(t =>
        this.prisma.depositFeeTier.create({
          data: {
            minAmount: t.minAmount,
            maxAmount: t.maxAmount ?? null,
            fee: t.fee,
          },
        }),
      ),
    );
    return created.map(t => ({
      id: t.id,
      minAmount: Number(t.minAmount),
      maxAmount: t.maxAmount !== null ? Number(t.maxAmount) : null,
      fee: Number(t.fee),
    }));
  }

  async getTransferFeeTiers() {
    const tiers = await this.prisma.transferFeeTier.findMany({
      orderBy: { minAmount: 'asc' },
    });
    return tiers.map(t => ({
      id: t.id,
      minAmount: Number(t.minAmount),
      maxAmount: t.maxAmount !== null ? Number(t.maxAmount) : null,
      fee: Number(t.fee),
    }));
  }

  async upsertTransferFeeTiers(tiers: { minAmount: number; maxAmount: number | null; fee: number }[]) {
    await this.prisma.transferFeeTier.deleteMany();
    const created = await this.prisma.$transaction(
      tiers.map(t =>
        this.prisma.transferFeeTier.create({
          data: {
            minAmount: t.minAmount,
            maxAmount: t.maxAmount ?? null,
            fee: t.fee,
          },
        }),
      ),
    );
    return created.map(t => ({
      id: t.id,
      minAmount: Number(t.minAmount),
      maxAmount: t.maxAmount !== null ? Number(t.maxAmount) : null,
      fee: Number(t.fee),
    }));
  }

  async blockAccount(
    id: string,
    dto: {
      isBlocked: boolean;
      blockReason?: string;
      blockedAmount?: number;
      isDefinitivelyBlocked?: boolean;
      unblockAt?: string;
    },
  ) {
    const account = await this.prisma.account.findUnique({
      where: { id },
      include: { user: true },
    });
    if (!account) {
      throw new NotFoundException('Account not found');
    }

    const isBlocked = dto.isBlocked;
    const blockReason = isBlocked ? dto.blockReason || 'Pa gen rezon espesifye' : null;
    const isDefinitivelyBlocked = isBlocked ? (dto.isDefinitivelyBlocked ?? false) : false;
    const blockedAmount = (isBlocked && !isDefinitivelyBlocked) ? (dto.blockedAmount ?? 0) : null;
    const unblockAt = isBlocked && dto.unblockAt ? new Date(dto.unblockAt) : null;

    const updatedAccount = await this.prisma.account.update({
      where: { id },
      data: {
        isBlocked,
        blockReason,
        blockedAmount,
        isDefinitivelyBlocked,
        unblockAt,
      },
    });

    try {
      const title = isBlocked ? 'Kont bloke / Account Restricted' : 'Kont debloke / Account Unrestricted';
      let message = '';
      if (isBlocked) {
        if (isDefinitivelyBlocked) {
          message = `Kont ou ${account.accountNumber} bloke nèt. Rezon: ${blockReason}`;
        } else {
          const formattedAmount = Number(blockedAmount).toLocaleString('en-US');
          message = `Kont ou ${account.accountNumber} bloke pou yon montan ${formattedAmount} ${account.currency}. Rezon: ${blockReason}`;
        }

        if (unblockAt) {
          message += ` (Bloke jiska: ${unblockAt.toLocaleString('ht-HT')})`;
        }
      } else {
        message = `Kont ou ${account.accountNumber} debloke nèt. Ou ka kontinye fè tranzaksyon yo.`;
      }

      await this.notifications.notify(account.userId, title, message, 'SECURITY', {
        accountId: account.id,
        isBlocked: String(isBlocked),
        isDefinitivelyBlocked: String(isDefinitivelyBlocked),
        blockedAmount: blockedAmount !== null ? String(blockedAmount) : '',
        blockReason: blockReason || '',
        unblockAt: unblockAt ? unblockAt.toISOString() : '',
      });
    } catch (pushError) {
      console.error('[AgisaIntegrationService] Failed to send block push notification:', pushError);
    }

    return updatedAccount;
  }

  async getPrivacyPolicy(lang?: string) {
    const selectedLang = lang === 'Kreyòl' ? 'Kreyòl' : lang === 'Français' ? 'Français' : 'English';
    const key = 'privacy-policy';

    let content = await this.prisma.legalContent.findUnique({
      where: {
        lang_key: {
          lang: selectedLang,
          key,
        },
      },
    });

    if (!content) {
      const defaults = DEFAULT_CONTENT[selectedLang];
      content = await this.prisma.legalContent.create({
        data: {
          lang: selectedLang,
          key,
          title: defaults.title,
          lastUpdated: defaults.lastUpdated,
          sections: defaults.sections as any,
        },
      });
    }

    return content;
  }

  async updatePrivacyPolicy(body: { lang: string; title: string; lastUpdated: string; sections: any[] }) {
    const { lang, title, lastUpdated, sections } = body;
    const selectedLang = lang === 'Kreyòl' ? 'Kreyòl' : lang === 'Français' ? 'Français' : 'English';
    const key = 'privacy-policy';

    return this.prisma.legalContent.upsert({
      where: {
        lang_key: {
          lang: selectedLang,
          key,
        },
      },
      update: {
        title,
        lastUpdated,
        sections: sections as any,
      },
      create: {
        lang: selectedLang,
        key,
        title,
        lastUpdated,
        sections: sections as any,
      },
    });
  }
}
