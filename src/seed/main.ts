import 'reflect-metadata';
import { NestFactory } from '@nestjs/core';
import { demoShop } from './demo';
import { loadEnvFile } from './load-env';
import { SeedModule } from './seed.module';
import { SeedService } from './seed.service';

async function main(): Promise<void> {
  loadEnvFile();
  if (!process.env.MONGO_URI || !process.env.COOKIE_SECRET) {
    throw new Error('Set MONGO_URI and COOKIE_SECRET before seeding');
  }
  const app = await NestFactory.createApplicationContext(SeedModule, {
    logger: false,
  });
  try {
    await app.get(SeedService).seed();
  } finally {
    await app.close();
  }
  console.log(`Shop code ${demoShop.code}`);
  console.log(`Admin ${demoShop.adminEmail} / ${demoShop.adminPassword}`);
  console.log(`Operator PIN ${demoShop.operatorPin}`);
}

void main().catch((error: unknown) => {
  console.error(error);
  process.exitCode = 1;
});
