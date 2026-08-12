import { PrismaClient } from '@prisma/client';

const prisma = new PrismaClient();

/** Telegram ids allowed to operate, straight from the env allowlist. */
function operatorIds(): bigint[] {
  return (process.env.OPERATOR_IDS ?? '')
    .split(',')
    .map((part) => part.trim())
    .filter(Boolean)
    .map((part) => BigInt(part));
}

async function main() {
  const ids = operatorIds();

  if (ids.length === 0) {
    console.log('seed: OPERATOR_IDS is empty, nothing to insert');
    return;
  }

  for (const telegramId of ids) {
    const operator = await prisma.operator.upsert({
      where: { telegramId },
      update: {},
      create: { telegramId, name: `Operator ${telegramId}` },
    });
    console.log(`seed: operator ${operator.telegramId} ready`);
  }
}

main()
  .catch((error) => {
    console.error(error);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());
