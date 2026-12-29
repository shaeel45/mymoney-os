import { Injectable } from '@nestjs/common';
import { Prisma } from '../generated/prisma/client';

@Injectable()
export class AuditService {
  /** Written in the same transaction as the change. Never put amounts, descriptions or secrets in meta. */
  record(tx: Prisma.TransactionClient, action: string, entity: string, entityId: string, meta?: Prisma.InputJsonValue) {
    return tx.auditLog.create({ data: { action, entity, entityId, meta } });
  }
}
