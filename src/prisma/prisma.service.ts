import { Injectable, OnModuleInit, OnModuleDestroy, BadRequestException } from '@nestjs/common';
import { PrismaClient } from '../generated/client/client';
import { PrismaMariaDb } from '@prisma/adapter-mariadb';
import { AccountType } from '../generated/client/enums';

@Injectable()
export class PrismaService extends PrismaClient implements OnModuleInit, OnModuleDestroy {
  constructor() {
    const dbUrl = process.env.DATABASE_URL;
    if (!dbUrl) {
      throw new Error('DATABASE_URL is not defined in the environment');
    }

    // Ensure we use the mariadb protocol and add stability parameters
    // We add them to the URL so the underlying driver picks them up
    let connectionString = dbUrl.startsWith('mysql://') 
      ? dbUrl.replace('mysql://', 'mariadb://') 
      : dbUrl;

    try {
      const url = new URL(connectionString);
      if (!url.searchParams.has('acquireTimeout')) {
        url.searchParams.set('acquireTimeout', '10000');
      }
      if (!url.searchParams.has('idleTimeout')) {
        url.searchParams.set('idleTimeout', '30'); // 30 seconds
      }
      // Railway sometimes requires this for stable proxy connections
      if (!url.searchParams.has('connectTimeout')) {
        url.searchParams.set('connectTimeout', '10000');
      }
      connectionString = url.toString();
    } catch (e) {
      // If URL parsing fails, just use the original
    }

    const adapter = new PrismaMariaDb(connectionString);

    // Initialize PrismaClient with the driver adapter
    super({ adapter });

    const base = this;
    const extended = this.$extends({
      query: {
        transaction: {
          async create({ args, query }) {
            const data = args?.data;
            if (data && data.accountId) {
              const accountId = data.accountId;
              const amount = Number(data.amount);

              // 1. Fetch the account to check type and currency
              const account = await base.account.findUnique({
                where: { id: accountId }
              });

              if (account) {
                // Check if account is blocked
                let isBlocked = account.isBlocked;
                if (isBlocked && account.unblockAt && new Date(account.unblockAt) <= new Date()) {
                  isBlocked = false; // The block has expired
                }

                if (isBlocked) {
                  if (account.isDefinitivelyBlocked) {
                    throw new BadRequestException(
                      `Kont sa a bloke nèt. Ou pa ka fè okenn tranzaksyon. Rezon: ${account.blockReason || 'Pa gen rezon'}`
                    );
                  }
                  if (amount < 0 && account.blockedAmount !== null) {
                    const remainingBalance = Number(account.balance) + amount; // amount is negative
                    if (remainingBalance < Number(account.blockedAmount)) {
                      const formattedBlocked = Number(account.blockedAmount).toLocaleString('en-US');
                      const currency = account.currency;
                      throw new BadRequestException(
                        `Tranzaksyon sa a refize paske gen yon montan ${formattedBlocked} ${currency} ki bloke sou kont sa a. Rezon: ${account.blockReason || 'Pa gen rezon'}`
                      );
                    }
                  }
                }

                // 2. Fetch configured limit or use defaults
                const limitConfig = await base.accountLimit.findUnique({
                  where: { accountType: account.type }
                });

                const DEFAULT_LIMITS: Record<string, { monthlyLimit: number; transactionLimit: number }> = {
                  PERSONAL: { monthlyLimit: 100000, transactionLimit: 100000 },
                  BUSINESS: { monthlyLimit: 1000000, transactionLimit: 500000 },
                  CARD: { monthlyLimit: 50000, transactionLimit: 10000 },
                  INVESTMENT: { monthlyLimit: 5000000, transactionLimit: 1000000 },
                  INSURANCE: { monthlyLimit: 2000000, transactionLimit: 500000 },
                };

                const monthlyLimit = limitConfig ? Number(limitConfig.monthlyLimit) : DEFAULT_LIMITS[account.type]?.monthlyLimit ?? 100000;
                const transactionLimit = limitConfig ? Number(limitConfig.transactionLimit) : DEFAULT_LIMITS[account.type]?.transactionLimit ?? 100000;

                // 3. Convert current transaction amount to HTG if the account currency is USD
                let amountInHtg = Math.abs(amount);
                if (account.currency === 'USD') {
                  const rate = await base.exchangeRate.findFirst({
                    orderBy: { createdAt: 'desc' }
                  });
                  const achatRate = rate ? Number(rate.achat) : 130; // default fallback rate 130
                  amountInHtg = Math.abs(amount) * achatRate;
                }

                // 4. Verify Single Transaction Limit (absolute value)
                if (amountInHtg > transactionLimit) {
                  const formattedLimit = transactionLimit.toLocaleString('en-US');
                  const formattedTxAmount = amountInHtg.toLocaleString('en-US');
                  throw new BadRequestException(
                    `Tranzaksyon sa a depase limit maksimòm pou yon sèl tranzaksyon ki se ${formattedLimit} HTG (Ou vle fè ${formattedTxAmount} HTG).`
                  );
                }

                // 5. Verify Monthly Cumulative Incoming Limit
                if (amount > 0) { // incoming
                  const now = new Date();
                  const startOfMonth = new Date(now.getFullYear(), now.getMonth(), 1);
                  const endOfMonth = new Date(now.getFullYear(), now.getMonth() + 1, 0, 23, 59, 59, 999);

                  // Sum all completed incoming transactions in the current calendar month
                  const incomingTransactions = await base.transaction.findMany({
                    where: {
                      accountId: account.id,
                      amount: { gt: 0 },
                      status: 'COMPLETED',
                      date: {
                        gte: startOfMonth,
                        lte: endOfMonth
                      }
                    }
                  });

                  const totalIncomingThisMonth = incomingTransactions.reduce((sum, tx) => sum + Number(tx.amount), 0);

                  let totalIncomingInHtg = totalIncomingThisMonth;
                  if (account.currency === 'USD') {
                    const rate = await base.exchangeRate.findFirst({
                      orderBy: { createdAt: 'desc' }
                    });
                    const achatRate = rate ? Number(rate.achat) : 130;
                    totalIncomingInHtg = totalIncomingThisMonth * achatRate;
                  }

                  if (totalIncomingInHtg + amountInHtg > monthlyLimit) {
                    const formattedLimit = monthlyLimit.toLocaleString('en-US');
                    const formattedCurrentIncoming = totalIncomingInHtg.toLocaleString('en-US');
                    const formattedTxAmount = amountInHtg.toLocaleString('en-US');
                    throw new BadRequestException(
                      `Kont sa a pa ka resevwa kòb ankò pou mwa sa a. Limit pa mwa a se ${formattedLimit} HTG. Ou deja resevwa ${formattedCurrentIncoming} HTG mwa sa a, epi tranzaksyon sa a se ${formattedTxAmount} HTG.`
                    );
                  }
                }
              }
            }
            return query(args);
          }
        }
      }
    });

    // Copy/define lifecycle methods on the extended client
    (extended as any).onModuleInit = async () => {
      await base.$connect();
    };
    (extended as any).onModuleDestroy = async () => {
      await base.$disconnect();
    };

    return extended as any;
  }


  async onModuleInit() {
    await this.$connect();
  }

  async onModuleDestroy() {
    await this.$disconnect();
  }
}
