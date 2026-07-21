"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
require("dotenv/config");
const prisma_service_1 = require("./src/prisma/prisma.service");
async function verify() {
    const prisma = new prisma_service_1.PrismaService();
    await prisma.onModuleInit();
    try {
        let account = await prisma.account.findFirst();
        if (!account) {
            console.log('No accounts found to test');
            return;
        }
        console.log(`Using account ${account.accountNumber} with type ${account.type} for testing...`);
        const origIsBlocked = account.isBlocked;
        const origBlockReason = account.blockReason;
        const origBlockedAmount = account.blockedAmount;
        const origIsDefBlock = account.isDefinitivelyBlocked;
        try {
            console.log('\n--- Test 1: Definitive Block ---');
            await prisma.account.update({
                where: { id: account.id },
                data: {
                    isBlocked: true,
                    isDefinitivelyBlocked: true,
                    blockReason: 'Verify definitive block test reason',
                },
            });
            try {
                await prisma.transaction.create({
                    data: {
                        accountId: account.id,
                        type: 'DEPOSIT',
                        amount: 100,
                        description: 'Test Definitive Block Create',
                    },
                });
                console.error('FAIL: Created transaction on definitively blocked account');
            }
            catch (err) {
                console.log('SUCCESS: Blocked definitive transaction correctly.');
                console.log('Error message:', err.message);
            }
            console.log('\n--- Test 2: Amount-based Block (Debit Exceeding Limit) ---');
            await prisma.account.update({
                where: { id: account.id },
                data: {
                    isBlocked: true,
                    isDefinitivelyBlocked: false,
                    blockedAmount: 5000,
                    balance: 6000,
                    blockReason: 'Verify amount block test reason',
                },
            });
            try {
                await prisma.transaction.create({
                    data: {
                        accountId: account.id,
                        type: 'WITHDRAWAL',
                        amount: -2000,
                        description: 'Test Amount Block Create',
                    },
                });
                console.error('FAIL: Debited amount below blocked limit');
            }
            catch (err) {
                console.log('SUCCESS: Restricted debit correctly.');
                console.log('Error message:', err.message);
            }
            console.log('\n--- Test 3: Amount-based Block (Debit Within Limit) ---');
            await prisma.account.update({
                where: { id: account.id },
                data: {
                    balance: 6000,
                },
            });
            try {
                const tx = await prisma.transaction.create({
                    data: {
                        accountId: account.id,
                        type: 'WITHDRAWAL',
                        amount: -500,
                        description: 'Test Allowed Debit Create',
                    },
                });
                console.log('SUCCESS: Debited amount within limit succeeded.');
                await prisma.transaction.delete({ where: { id: tx.id } });
            }
            catch (err) {
                console.error('FAIL: Debit within limit rejected:', err.message);
            }
        }
        finally {
            console.log('\n--- Restoring original state ---');
            await prisma.account.update({
                where: { id: account.id },
                data: {
                    isBlocked: origIsBlocked,
                    blockReason: origBlockReason,
                    blockedAmount: origBlockedAmount,
                    isDefinitivelyBlocked: origIsDefBlock,
                },
            });
            console.log('State restored.');
        }
    }
    catch (err) {
        console.error('Verification script failed:', err);
    }
    finally {
        await prisma.onModuleDestroy();
    }
}
verify();
//# sourceMappingURL=verify-blocking.js.map