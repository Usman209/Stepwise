import { Injectable, OnModuleDestroy } from '@nestjs/common';
import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient } from '../generated/prisma/client';
import { AppConfig } from '../config/app-config.service';
import { TenantTx, withTenant } from './tenant';

@Injectable()
export class PrismaService extends PrismaClient implements OnModuleDestroy {
  constructor(config: AppConfig) {
    super({ adapter: new PrismaPg({ connectionString: config.databaseUrl }) });
  }

  /** See withTenant: one transaction restricted to a tenant's rows by row-level security. */
  withTenant<T>(tenantId: string | null, fn: (tx: TenantTx) => Promise<T>) {
    return withTenant(this, tenantId, fn);
  }

  async onModuleDestroy() {
    await this.$disconnect();
  }
}
