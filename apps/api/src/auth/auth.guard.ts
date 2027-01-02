import { CanActivate, ExecutionContext, Injectable, SetMetadata, UnauthorizedException } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { JwtService } from '@nestjs/jwt';
import { AuthService, type AccessClaims } from './auth.service';

/** Every route requires a session unless marked @Public(). */
export const Public = () => SetMetadata('public', true);
/** Native device tokens are accepted only on routes marked with this, never on the whole API. */
export const DeviceTokenAllowed = () => SetMetadata('deviceToken', true);

@Injectable()
export class AuthGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly jwt: JwtService,
    private readonly auth: AuthService,
  ) {}

  async canActivate(context: ExecutionContext) {
    if (this.reflector.getAllAndOverride<boolean>('public', [context.getHandler(), context.getClass()])) return true;
    const request = context.switchToHttp().getRequest();
    const [scheme, token] = String(request.headers.authorization ?? '').split(' ');
    if (scheme !== 'Bearer' || !token) throw new UnauthorizedException();

    let claims: AccessClaims | null = null;
    try {
      const decoded = await this.jwt.verifyAsync<AccessClaims>(token, { algorithms: ['HS256'] });
      if (typeof decoded.sub === 'string' && typeof decoded.fam === 'string') claims = { sub: decoded.sub, fam: decoded.fam };
    } catch {
      claims = null;
    }
    if (claims) {
      if (!(await this.auth.isActive(claims.fam))) throw new UnauthorizedException();
    } else {
      const allowed = this.reflector.getAllAndOverride<boolean>('deviceToken', [context.getHandler(), context.getClass()]);
      claims = allowed ? await this.auth.resolveDeviceToken(token) : null;
      if (!claims) throw new UnauthorizedException();
    }
    request.auth = claims;
    return true;
  }
}
