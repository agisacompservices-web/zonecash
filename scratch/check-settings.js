
const { PrismaClient } = require('@prisma/client');
const prisma = new PrismaClient();

async function main() {
  const setting = await prisma.globalChangeSetting.findFirst({
    orderBy: { createdAt: 'desc' },
  });
  const rate = await prisma.exchangeRate.findFirst({
    orderBy: { createdAt: 'desc' },
  });

  console.log('--- SETTINGS ---');
  console.log(JSON.stringify(setting, null, 2));
  console.log('--- RATES ---');
  console.log(JSON.stringify(rate, null, 2));
}

main()
  .catch((e) => console.error(e))
  .finally(async () => {
    await prisma.$disconnect();
  });
