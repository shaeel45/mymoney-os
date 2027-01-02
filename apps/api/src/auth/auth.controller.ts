import { Body, Controller, HttpCode, Post, Req, UseGuards } from '@nestjs/common';
import { Throttle, ThrottlerGuard } from '@nestjs/throttler';
import { deviceTokenSchema, loginSchema, refreshSchema, type DeviceTokenInput } from '@mymoney/contracts';
import { ZodPipe } from '../common/zod.pipe';
import { AuthService, type AccessClaims } from './auth.service';
import { Public } from './auth.guard';

@Controller('auth')
export class AuthController {
  constructor(private readonly auth: AuthService) {}

  @Public()
  @UseGuards(ThrottlerGuard)
  @Throttle({ default: { limit: 5, ttl: 60_000 } })
  @Post('login')
  @HttpCode(200)
  login(@Body(new ZodPipe(loginSchema)) body: { email: string; password: string }) {
    return this.auth.login(body.email, body.password);
  }

  @Public()
  @UseGuards(ThrottlerGuard)
  @Post('refresh')
  @HttpCode(200)
  refresh(@Body(new ZodPipe(refreshSchema)) body: { refreshToken: string }) {
    return this.auth.refresh(body.refreshToken);
  }

  @Post('device-token')
  @HttpCode(200)
  deviceToken(@Body(new ZodPipe(deviceTokenSchema)) body: DeviceTokenInput, @Req() request: { auth: AccessClaims }) {
    return this.auth.issueDeviceToken(request.auth.sub, request.auth.fam, body.name);
  }

  @Post('logout')
  @HttpCode(204)
  logout(@Req() request: { auth: { fam: string } }) {
    return this.auth.logout(request.auth.fam);
  }
}
