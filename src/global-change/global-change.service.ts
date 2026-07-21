import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { TransactionType, TransactionStatus } from '../generated/client/enums';
import { CloudinaryService } from '../cloudinary/cloudinary.service';
import { ExchangeRateService } from '../exchange-rate/exchange-rate.service';
import { NotificationsService } from '../notifications/notifications.service';

@Injectable()
export class GlobalChangeService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly cloudinary: CloudinaryService,
    private readonly exchangeRate: ExchangeRateService,
    private readonly notifications: NotificationsService,
  ) { }

  async getFees() {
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
      agentCommissionPercentage: Number(setting.agentCommissionPercentage || 1.00)
    };
  }

  async getBasket() {
    return this.prisma.basket.findMany({
      orderBy: { createdAt: 'desc' },
      include: {
        transaction: {
          include: {
            account: {
              include: {
                user: true
              }
            }
          }
        }
      }
    });
  }

  async getStatus(userId: string) {
    return this.prisma.globalChangeRegistration.findFirst({
      where: { userId },
      orderBy: { createdAt: 'desc' },
    });
  }

  async getAllRegistrations() {
    return this.prisma.globalChangeRegistration.findMany({
      include: {
        user: {
          select: {
            fullName: true,
            email: true,
            phone: true,
          }
        }
      },
      orderBy: { createdAt: 'desc' }
    });
  }

  async approveRegistration(id: string) {
    const reg = await this.prisma.globalChangeRegistration.update({
      where: { id },
      data: { status: 'APPROVED' },
      include: { user: true }
    });

    await this.notifications.sendPushToUser(
      reg.userId,
      'Money Market Approved!',
      'Congratulations! Your Money Market application has been approved. You can now start using the service.',
      { type: 'GLOBAL_CHANGE_STATUS', status: 'APPROVED' }
    ).catch(() => { });

    return reg;
  }

  async rejectRegistration(id: string) {
    const reg = await this.prisma.globalChangeRegistration.update({
      where: { id },
      data: { status: 'REJECTED' },
      include: { user: true }
    });

    await this.notifications.sendPushToUser(
      reg.userId,
      'Money Market Application Update',
      'Your Money Market application has been rejected. Please contact support for more details.',
      { type: 'GLOBAL_CHANGE_STATUS', status: 'REJECTED' }
    ).catch(() => { });

    return reg;
  }

  async getAllRequests() {
    return this.prisma.globalChangeRequest.findMany({
      include: {
        requester: {
          select: {
            fullName: true,
            email: true,
            phone: true,
          }
        },
        provider: {
          select: {
            fullName: true,
            email: true,
            phone: true,
          }
        }
      },
      orderBy: { createdAt: 'desc' }
    });
  }

  // -------------------------------------------------------------
  // P2P Money Market Requests
  // -------------------------------------------------------------

  async createRequest(userId: string, dto: { amount: number; currency: 'HTG' | 'USD'; targetCurrency: 'HTG' | 'USD'; accountId: string }) {
    return this.prisma.globalChangeRequest.create({
      data: {
        requesterId: userId,
        amount: dto.amount,
        currency: dto.currency,
        targetCurrency: dto.targetCurrency,
        status: 'PENDING'
      }
    });
  }

  async getMyRequests(userId: string) {
    return this.prisma.globalChangeRequest.findMany({
      where: { requesterId: userId },
      orderBy: { createdAt: 'desc' },
      include: { provider: true }
    });
  }

  async getPendingRequests(userId: string) {
    return this.prisma.globalChangeRequest.findMany({
      where: {
        OR: [
          { status: 'PENDING', requesterId: { not: userId } },
          { status: 'ACCEPTED', providerId: userId }
        ]
      },
      include: {
        requester: {
          select: { fullName: true, phone: true }
        }
      },
      orderBy: { createdAt: 'desc' }
    });
  }

  async acceptRequest(userId: string, requestId: string) {
    // Check if user is an approved agent
    const reg = await this.getStatus(userId);
    if (!reg || reg.status !== 'APPROVED') {
      throw new BadRequestException('Ou dwe yon ajan Money Market apwouve pou w aksepte demann sa yo.');
    }

    const request = await this.prisma.globalChangeRequest.findUnique({
      where: { id: requestId }
    });

    if (!request) throw new NotFoundException('Demann sa pa egziste.');
    if (request.requesterId === userId) {
      throw new BadRequestException('Ou pa ka aksepte pwòp demann ou.');
    }

    // Check if agent has enough balance in the target currency
    const rates = await this.exchangeRate.getCurrent();
    let finalAmountNeeded = 0;
    if (request.currency === 'USD' && request.targetCurrency === 'HTG') {
      finalAmountNeeded = Number(request.amount) * Number(rates.achat);
    } else if (request.currency === 'HTG' && request.targetCurrency === 'USD') {
      finalAmountNeeded = Number(request.amount) / Number(rates.vente);
    }

    const agentTargetAccount = await this.prisma.account.findFirst({
      where: { userId, currency: request.targetCurrency }
    });

    if (!agentTargetAccount || Number(agentTargetAccount.balance) < finalAmountNeeded) {
      throw new BadRequestException(`Ou pa gen ase kòb (${request.targetCurrency}) pou w aksepte demann sa a.`);
    }

    return this.prisma.globalChangeRequest.update({
      where: { id: requestId },
      data: {
        providerId: userId,
        status: 'ACCEPTED'
      }
    });
  }

  async completeRequest(userId: string, requestId: string, providerAccountId: string) {
    const request = await this.prisma.globalChangeRequest.findUnique({
      where: { id: requestId },
      include: { requester: true }
    });

    if (!request || request.status !== 'ACCEPTED' || request.providerId !== userId) {
      throw new BadRequestException('Demann sa pa disponib oswa li pa sou non ou.');
    }

    // 1. Get Accounts
    const providerAccount = await this.prisma.account.findUnique({
      where: { id: providerAccountId }
    });

    if (!providerAccount || providerAccount.userId !== userId) {
      throw new BadRequestException('Kont ou chwazi a pa bon.');
    }

    if (providerAccount.currency !== request.targetCurrency) {
      throw new BadRequestException(`Kont ou chwazi a dwe nan deviz destinasyon an (${request.targetCurrency}).`);
    }


    const requesterAccount = await this.prisma.account.findFirst({
      where: { userId: request.requesterId, currency: request.targetCurrency }
    });

    if (!requesterAccount) {
      throw new BadRequestException('Kliyan an pa gen yon kont nan deviz destinasyon an.');
    }

    if (request.currency === request.targetCurrency) {
      throw new BadRequestException('Deviz sous la ak deviz destinasyon an dwe diferan.');
    }

    // 2. Calculate Exchange
    const rates = await this.exchangeRate.getCurrent();
    const fees = await this.getFees();

    let finalAmountToCredit = 0;
    let profitAmount = 0;
    let rateApplied = 0;

    if (request.currency === 'USD' && request.targetCurrency === 'HTG') {
      rateApplied = Number(rates.achat);
      finalAmountToCredit = Number(request.amount) * rateApplied;
      profitAmount = Number(request.amount) * (Number(rates.reference) - rateApplied);
    } else if (request.currency === 'HTG' && request.targetCurrency === 'USD') {
      rateApplied = Number(rates.vente);
      finalAmountToCredit = Number(request.amount) / rateApplied;
      profitAmount = (Number(request.amount) / rateApplied) * (rateApplied - Number(rates.reference));
    }
    profitAmount = Math.max(0, profitAmount);

    // Check balance against what needs to be GIVEN
    if (Number(providerAccount.balance) < finalAmountToCredit) {
      throw new BadRequestException(`Ou pa gen ase kòb (${finalAmountToCredit} ${request.targetCurrency}) pou w fè operasyon an.`);
    }

    const agentCommission = (profitAmount * fees.agentCommissionPercentage) / 100;
    console.log(`[DEBUG] Request ${requestId}: Profit=${profitAmount}, Commission=${agentCommission} (Rate: ${rateApplied}, Ref: ${rates.reference})`);

    // 4. Atomic Transaction
    const result = await this.prisma.$transaction(async (tx) => {
      // 1. Get Requester's Source Account
      const requesterSourceAccount = await tx.account.findFirst({
        where: { userId: request.requesterId, currency: request.currency }
      });

      if (!requesterSourceAccount || Number(requesterSourceAccount.balance) < Number(request.amount)) {
        throw new BadRequestException('Kliyan an pa gen ase kòb sou kont li pou tranzaksyon sa.');
      }

      // 2. Get Provider's Receiving Account (Source Currency)
      const providerSourceAccount = await tx.account.findFirst({
        where: { userId: userId, currency: request.currency }
      });

      if (!providerSourceAccount) {
        throw new BadRequestException('Ou pa gen yon kont nan deviz sous la pou w resevwa kòb la.');
      }

      // --- EXECUTION ---

      // A. Requester: Debit Source, Credit Target
      await tx.account.update({
        where: { id: requesterSourceAccount.id },
        data: { balance: { decrement: request.amount } }
      });
      await tx.account.update({
        where: { id: requesterAccount.id },
        data: { balance: { increment: finalAmountToCredit } }
      });

      // B. Provider: Credit Source, Debit Target
      await tx.account.update({
        where: { id: providerSourceAccount.id }, // RECEIVE account
        data: { balance: { increment: request.amount } }
      });
      await tx.account.update({
        where: { id: providerAccount.id }, // GIVE account (selected in UI)
        data: { balance: { decrement: finalAmountToCredit } }
      });

      // Create Transactions for Provider
      const providerReceiveTx = await tx.transaction.create({
        data: {
          accountId: providerSourceAccount.id,
          type: 'DEPOSIT',
          amount: Number(request.amount),
          status: 'COMPLETED',
          description: `Money Market Fulfill: Received ${request.amount} ${request.currency} from ${request.requester.fullName}`
        }
      });

      const providerGiveTx = await tx.transaction.create({
        data: {
          accountId: providerAccount.id,
          type: 'WITHDRAWAL',
          amount: -finalAmountToCredit,
          status: 'COMPLETED',
          description: `Money Market Fulfill: Provided ${finalAmountToCredit} ${request.targetCurrency} to ${request.requester.fullName}`
        }
      });

      // Create the Debit Transaction for Requester (NOW at completion)
      const requesterDebitTx = await tx.transaction.create({
        data: {
          accountId: requesterSourceAccount.id,
          type: 'SERVICE_PAYMENT',
          amount: -Number(request.amount),
          status: 'COMPLETED',
          description: `Money Market Request: ${request.amount} ${request.currency} -> ${request.targetCurrency}`
        }
      });

      const requesterTx = await tx.transaction.create({
        data: {
          accountId: requesterAccount.id,
          type: 'DEPOSIT',
          amount: finalAmountToCredit,
          status: 'COMPLETED',
          description: `Money Market Deposit: Received from P2P Network (${request.amount} ${request.currency} converted @ ${rateApplied})`
        }
      });

      // Commission for Agent
      if (agentCommission > 0) {
        // Find Agent's HTG account for commission
        const agentHtgAccount = await tx.account.findFirst({
          where: { userId, currency: 'HTG' }
        });

        if (agentHtgAccount) {
          await tx.account.update({
            where: { id: agentHtgAccount.id },
            data: { balance: { increment: agentCommission } }
          });

          const commissionTx = await tx.transaction.create({
            data: {
              accountId: agentHtgAccount.id,
              type: 'SERVICE_PAYMENT',
              amount: agentCommission,
              status: 'COMPLETED',
              description: `Money Market Commission for request ${request.id}`
            }
          });
        }
      }

      // Record Global Profit in Basket
      await tx.basket.create({
        data: {
          transactionId: providerGiveTx.id,
          amount: profitAmount - agentCommission,
          description: `P2P Money Market Profit (Agent: ${userId})`
        }
      });

      // Update Request
      return tx.globalChangeRequest.update({
        where: { id: requestId },
        data: {
          status: 'COMPLETED',
          commissionAmount: agentCommission,
          profitShared: profitAmount
        }
      });
    }, { timeout: 15000 });

    // 5. Notifications
    // Notify Requester
    await this.notifications.notify(
      request.requesterId,
      'Money Market Completed!',
      `Your exchange of ${request.amount} ${request.currency} to ${request.targetCurrency} has been completed by the network.`,
      'TRANSACTION',
      { requestId: request.id, status: 'COMPLETED' }
    ).catch(() => { });

    // Notify Provider (Agent)
    await this.notifications.notify(
      userId,
      'Money Market Success!',
      `You have successfully fulfilled an exchange for ${request.amount} ${request.currency}. Your commission has been credited.`,
      'TRANSACTION',
      { requestId: request.id, status: 'COMPLETED' }
    ).catch(() => { });

    return result;
  }

  async register(
    userId: string,
    dto: {
      type: string;
      accountId: string;
      companyName?: string;
      sector?: string;
      patentImage?: string; // base64 or URL if already uploaded? better to use file upload in controller
    },
    patentFile?: Express.Multer.File,
  ) {
    // 0. Check if already registered (Block only if PENDING or APPROVED)
    const existingRegistration = await this.prisma.globalChangeRegistration.findFirst({
      where: {
        userId,
        status: { in: ['PENDING', 'APPROVED'] }
      },
    });

    if (existingRegistration) {
      const statusMsg = existingRegistration.status === 'APPROVED' ? 'Approved' : 'Pending';
      throw new BadRequestException(`You have an ${statusMsg} request for Money Market.`);
    }

    // 1. Get current fees
    const fees = await this.getFees();
    const feeAmount = dto.type === 'BUSINESS' ? fees.businessFee : fees.personalFee;

    // 2. Check account balance and currency
    const account = await this.prisma.account.findUnique({
      where: { id: dto.accountId },
    });

    if (!account) {
      throw new NotFoundException('Account not found');
    }

    if (account.userId !== userId) {
      throw new BadRequestException('Account does not belong to user');
    }

    let amountToDebit = feeAmount;
    let rateUsed = 1;

    if (account.currency === 'USD') {
      const rate = await this.exchangeRate.getCurrent();
      rateUsed = Number(rate.achat);
      amountToDebit = feeAmount / rateUsed;
    }

    if (Number(account.balance) < amountToDebit) {
      const currencyLabel = account.currency === 'USD' ? '$' : 'HTG';
      throw new BadRequestException(`Insufficient balance. Required: ${amountToDebit.toFixed(2)} ${currencyLabel}`);
    }

    // 3. Upload patent if provided
    let patentUrl: string | null = null;
    if (patentFile) {
      const uploadRes = await this.cloudinary.uploadImage(patentFile, 'felcash/global-change/patents');
      patentUrl = uploadRes.secure_url;
    }

    // 4. Perform transaction
    const result = await this.prisma.$transaction(async (tx) => {
      // Debit account
      await tx.account.update({
        where: { id: account.id },
        data: { balance: { decrement: amountToDebit } },
      });

      // Create transaction record
      const transaction = await tx.transaction.create({
        data: {
          accountId: account.id,
          type: TransactionType.SERVICE_PAYMENT,
          amount: -amountToDebit,
          status: TransactionStatus.COMPLETED,
          description: `Activation Money Market (${dto.type})${account.currency === 'USD' ? ` (HTG ${feeAmount} @ ${rateUsed})` : ''}`,
        },
      });

      // Create basket record (Always in HTG for company revenue tracking)
      await tx.basket.create({
        data: {
          transactionId: transaction.id,
          amount: feeAmount,
          currency: 'HTG',
          description: `Frais d'activation Money Market (${dto.type}) - User: ${userId} ${account.currency === 'USD' ? `(Paid USD ${amountToDebit.toFixed(2)})` : ''}`,
        },
      });

      // Create registration record
      const registration = await tx.globalChangeRegistration.create({
        data: {
          userId,
          type: dto.type,
          companyName: dto.companyName,
          sector: dto.sector,
          patentUrl,
          status: 'PENDING',
          feeAmount,
          feeCurrency: account.currency,
          feeTransactionId: transaction.id,
        },
      });

      return registration;
    });

    return result;
  }
}
