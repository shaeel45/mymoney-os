import { Injectable, UnauthorizedException } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { PrismaService } from '../database/prisma.service';
import { AuditService } from '../audit/audit.service';
import { Prisma } from '../generated/prisma/client';
import { hashPassword, verifyPassword } from './password';

const REFRESH_DAYS = 30;
const sha256 = (v: string) => createHash('sha256').update(v).digest('hex');

export interface AccessClaims { sub: string; fam: string }

@Injectable()
export class AuthService {
  // Used when the email is unknown, so both failures take similar time.
  private readonly dummyHash = hashPassword(randomUUID());

  constructor(
    private readonly db: PrismaService,
    private readonly jwt: JwtService,
    private readonly audit: AuditService,
  ) {}

  async login(email: string, password: string) {
    const user = await this.db.user.findUnique({ where: { email: email.toLowerCase() } });
    const ok = await verifyPassword(user?.passwordHash ?? (await this.dummyHash), password);
    if (!user || !ok) throw new UnauthorizedException('Wrong email or password');
    return this.db.$transaction(async (tx) => {
      await this.audit.record(tx, 'auth.login', 'User', user.id);
      return this.issue(tx, user.id, randomUUID());
    });
  }

  /** Rotates the refresh token. Presenting a used token ends the whole session family. */
  async refresh(refreshToken: string) {
    const session = await this.db.session.findUnique({ where: { refreshHash: sha256(refreshToken) } });
    if (!session || session.expiresAt < new Date()) throw new UnauthorizedException('Session expired');

    const tokens = await this.db.$transaction(async (tx) => {
      const { count } = await tx.session.updateMany({
        where: { id: session.id, revokedAt: null },
        data: { revokedAt: new Date() },
      });
      return count === 1 ? this.issue(tx, session.userId, session.familyId) : null;
    });
    if (!tokens) {
      await this.revokeFamily(session.familyId, 'auth.refresh_reuse');
      throw new UnauthorizedException('Session expired');
    }
    return tokens;
  }

  logout(familyId: string) {
    return this.revokeFamily(familyId, 'auth.logout');
  }

  async isActive(familyId: string) {
    return (await this.db.session.count({ where: { familyId, revokedAt: null, expiresAt: { gt: new Date() } } })) > 0;
  }

  /** Issues an opaque token for native background capture. Only its hash is stored. */
  async issueDeviceToken(userId: string, familyId: string, name?: string) {
    if (!(await this.isActive(familyId))) throw new UnauthorizedException('Session expired');
    const token = `mmdt_${randomBytes(32).toString('base64url')}`;
    const row = await this.db.$transaction(async (tx) => {
      const created = await tx.deviceToken.create({
        data: { userId, familyId, name: name ?? null, tokenHash: sha256(token) },
        select: { id: true, name: true, createdAt: true },
      });
      await this.audit.record(tx, 'auth.device_token', 'DeviceToken', created.id);
      return created;
    });
    return { id: row.id, token, name: row.name, createdAt: row.createdAt };
  }

  /** Resolves a device token to its session family; revoked tokens and dead families fail. */
  async resolveDeviceToken(token: string): Promise<AccessClaims | null> {
    if (!token.startsWith('mmdt_')) return null;
    const row = await this.db.deviceToken.findUnique({
      where: { tokenHash: sha256(token) },
      select: { userId: true, familyId: true, revokedAt: true },
    });
    if (!row || row.revokedAt || !(await this.isActive(row.familyId))) return null;
    return { sub: row.userId, fam: row.familyId };
  }

  private async revokeFamily(familyId: string, action: string) {
    await this.db.$transaction(async (tx) => {
      const now = new Date();
      await tx.session.updateMany({ where: { familyId, revokedAt: null }, data: { revokedAt: now } });
      await tx.deviceToken.updateMany({ where: { familyId, revokedAt: null }, data: { revokedAt: now } });
      await this.audit.record(tx, action, 'Session', familyId);
    });
  }

  private async issue(tx: Prisma.TransactionClient, userId: string, familyId: string) {
    const refreshToken = randomBytes(32).toString('base64url');
    await tx.session.create({
      data: {
        userId,
        familyId,
        refreshHash: sha256(refreshToken),
        expiresAt: new Date(Date.now() + REFRESH_DAYS * 86_400_000),
      },
    });
    const claims: AccessClaims = { sub: userId, fam: familyId };
    return { accessToken: await this.jwt.signAsync(claims), refreshToken, expiresInSeconds: 900 };
  }
}
