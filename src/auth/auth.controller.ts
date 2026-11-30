import {
  Body,
  Controller,
  Get,
  HttpCode,
  Post,
  Res,
  UseGuards,
} from '@nestjs/common';
import type { Response } from 'express';
import type { MeResponse } from '../contract';
import { AllowsBooksWrite, CurrentSession, Public } from '../common/decorators';
import {
  clearSessionCookie,
  writeSessionCookie,
} from '../common/session-cookie';
import { toMe, type SessionState } from '../common/session';
import { AuthGuard } from './auth.guard';
import { AuthService } from './auth.service';
import { AdminLoginDto, OperatorLoginDto } from './dto';

@Controller('auth')
@UseGuards(AuthGuard)
export class AuthController {
  constructor(private readonly auth: AuthService) {}

  @Post('admin/login')
  @Public()
  @HttpCode(200)
  async adminLogin(
    @Body() body: AdminLoginDto,
    @Res({ passthrough: true }) res: Response,
  ): Promise<MeResponse> {
    const session = await this.auth.adminLogin(body);
    writeSessionCookie(res, session.userId);
    return toMe(session);
  }

  @Post('operator/login')
  @Public()
  @HttpCode(200)
  async operatorLogin(
    @Body() body: OperatorLoginDto,
    @Res({ passthrough: true }) res: Response,
  ): Promise<MeResponse> {
    const session = await this.auth.operatorLogin(body);
    writeSessionCookie(res, session.userId);
    return toMe(session);
  }

  @Post('logout')
  @AllowsBooksWrite()
  @HttpCode(204)
  logout(@Res({ passthrough: true }) res: Response): void {
    clearSessionCookie(res);
  }

  @Get('me')
  me(@CurrentSession() session: SessionState): MeResponse {
    return toMe(session);
  }
}
