import {
  Controller,
  Post,
  Get,
  Body,
  Req,
  Res,
  Header,
  ForbiddenException,
  HttpCode,
  HttpStatus,
  UseGuards,
} from '@nestjs/common';
import { ApiTags, ApiOperation, ApiResponse, ApiBearerAuth } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import { Request, Response } from 'express';
import { ConfigService } from '@nestjs/config';
import { AuthService } from './auth.service';
import { RegisterDto } from './dto/register.dto';
import { LoginDto } from './dto/login.dto';
import { ChangePasswordDto } from './dto/change-password.dto';
import { ForgotPasswordDto } from './dto/forgot-password.dto';
import { VerifyOtpDto } from './dto/verify-otp.dto';
import { ResetPasswordDto } from './dto/reset-password.dto';
import { ResetPasswordDirectDto } from './dto/reset-password-direct.dto';
import { Public } from '../common/decorators/public.decorator';
import { CurrentUser, CurrentUserPayload } from '../common/decorators/current-user.decorator';
import { JwtAuthGuard } from '../common/guards/jwt-auth.guard';
import {
  StandardSuccessResponseDto,
  StandardErrorResponseDto,
} from '../common/dto/api-response.dto';

@ApiTags('Auth')
@Controller('auth')
export class AuthController {
  constructor(
    private readonly authService: AuthService,
    private readonly configService: ConfigService,
  ) {}

  private get refreshCookie() {
    const secure = this.configService.get('nodeEnv') === 'production';
    return {
      name: secure ? '__Host-bv-refresh' : 'bv-refresh',
      options: { httpOnly: true, secure, sameSite: 'strict' as const, path: '/' },
    };
  }

  private requireSessionHeader(req: Request) {
    if (req.headers['x-requested-with'] !== 'BariVara') throw new ForbiddenException();
  }

  private readRefreshCookie(req: Request) {
    const prefix = this.refreshCookie.name + '=';
    return req.headers.cookie?.split(';').map((part) => part.trim())
      .find((part) => part.startsWith(prefix))?.slice(prefix.length);
  }

  private sendSession<T>(res: Response, result: { refresh: { token: string; expiresAt: Date }; message: string; data: T }) {
    const { refresh, ...body } = result;
    const { name, options } = this.refreshCookie;
    res.cookie(name, refresh.token, { ...options, expires: refresh.expiresAt });
    return body;
  }

  @Public()
  @Post('register')
  @Header('Cache-Control', 'no-store')
  // Stricter limit: 10 requests/min to deter registration abuse
  @Throttle({ default: { ttl: 60000, limit: 10 } })
  @ApiOperation({ summary: 'নতুন অ্যাকাউন্ট তৈরি করুন' })
  @ApiResponse({ status: 201, type: StandardSuccessResponseDto })
  @ApiResponse({ status: 400, type: StandardErrorResponseDto })
  @ApiResponse({ status: 409, type: StandardErrorResponseDto })
  async register(@Body() dto: RegisterDto, @Req() req: Request, @Res({ passthrough: true }) res: Response) {
    this.requireSessionHeader(req);
    const ipAddress = req.ip || req.socket?.remoteAddress;
    const userAgent = req.headers['user-agent'];
    return this.sendSession(res, await this.authService.register(dto, ipAddress, userAgent));
  }

  @Public()
  @Post('login')
  @Header('Cache-Control', 'no-store')
  @HttpCode(HttpStatus.OK)
  // Stricter limit: 10 requests/min to deter brute-force
  @Throttle({ default: { ttl: 60000, limit: 10 } })
  @ApiOperation({ summary: 'লগইন করুন (ইমেইল অথবা ফোন নম্বর)' })
  @ApiResponse({ status: 200, type: StandardSuccessResponseDto })
  @ApiResponse({ status: 401, type: StandardErrorResponseDto })
  async login(@Body() dto: LoginDto, @Req() req: Request, @Res({ passthrough: true }) res: Response) {
    this.requireSessionHeader(req);
    const ipAddress = req.ip || req.socket?.remoteAddress;
    const userAgent = req.headers['user-agent'];
    return this.sendSession(res, await this.authService.login(dto, ipAddress, userAgent));
  }

  @Public()
  @Post('refresh')
  @HttpCode(HttpStatus.OK)
  // Stricter limit: 20 requests/min (refresh is more frequent than login)
  @Throttle({ default: { ttl: 60000, limit: 20 } })
  @ApiOperation({ summary: 'রিফ্রেশ টোকেন দিয়ে নতুন অ্যাক্সেস টোকেন নিন' })
  @ApiResponse({ status: 200, type: StandardSuccessResponseDto })
  @ApiResponse({ status: 401, type: StandardErrorResponseDto })
  @Header('Cache-Control', 'no-store')
  async refresh(@Req() req: Request) {
    this.requireSessionHeader(req);
    return this.authService.refresh(this.readRefreshCookie(req));
  }

  @Public()
  @Post('logout')
  @HttpCode(HttpStatus.OK)
  @Header('Cache-Control', 'no-store')
  async logout(@Req() req: Request, @Res({ passthrough: true }) res: Response) {
    return this.endSession(req, res, false);
  }

  @Public()
  @Post('logout-all')
  @HttpCode(HttpStatus.OK)
  @Header('Cache-Control', 'no-store')
  async logoutAll(@Req() req: Request, @Res({ passthrough: true }) res: Response) {
    return this.endSession(req, res, true);
  }

  private async endSession(req: Request, res: Response, all: boolean) {
    this.requireSessionHeader(req);
    const body = await this.authService.logout(
      this.readRefreshCookie(req), all, req.ip || req.socket?.remoteAddress, req.headers['user-agent'],
    );
    const { name, options } = this.refreshCookie;
    res.clearCookie(name, options);
    return body;
  }

  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth()
  @Get('me')
  @ApiOperation({ summary: 'বর্তমান লগইনকৃত ব্যবহারকারীর তথ্য দেখুন' })
  @ApiResponse({ status: 200, type: StandardSuccessResponseDto })
  @ApiResponse({ status: 401, type: StandardErrorResponseDto })
  async getMe(@CurrentUser() user: CurrentUserPayload) {
    return this.authService.getProfile(user.id);
  }

  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth()
  @Post('change-password')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'পাসওয়ার্ড পরিবর্তন করুন (লগইন থাকা অবস্থায়)' })
  @ApiResponse({ status: 200, type: StandardSuccessResponseDto })
  @ApiResponse({ status: 400, type: StandardErrorResponseDto })
  @ApiResponse({ status: 401, type: StandardErrorResponseDto })
  async changePassword(
    @CurrentUser() user: CurrentUserPayload,
    @Body() dto: ChangePasswordDto,
  ) {
    return this.authService.changePassword(user.id, dto);
  }

  @Public()
  @Post('forgot-password')
  @HttpCode(HttpStatus.OK)
  // Strict rate limit: 5 requests/min for password reset requests
  @Throttle({ default: { ttl: 60000, limit: 5 } })
  @ApiOperation({ summary: 'পাসওয়ার্ড ভুলে গেলে ইমেইল ওটিপি অনুরোধ করুন' })
  @ApiResponse({ status: 200, type: StandardSuccessResponseDto })
  async forgotPassword(@Body() dto: ForgotPasswordDto, @Req() req: Request) {
    const ipAddress = req.ip || req.socket?.remoteAddress;
    const userAgent = req.headers['user-agent'];
    return this.authService.forgotPassword(dto, ipAddress, userAgent);
  }

  @Public()
  @Post('verify-password-reset-otp')
  @HttpCode(HttpStatus.OK)
  // Strict rate limit: 10 requests/min
  @Throttle({ default: { ttl: 60000, limit: 10 } })
  @ApiOperation({ summary: 'পাসওয়ার্ড রিসেট ওটিপি কোড যাচাই করুন' })
  @ApiResponse({ status: 200, type: StandardSuccessResponseDto })
  @ApiResponse({ status: 400, type: StandardErrorResponseDto })
  async verifyPasswordResetOtp(@Body() dto: VerifyOtpDto, @Req() req: Request) {
    const ipAddress = req.ip || req.socket?.remoteAddress;
    const userAgent = req.headers['user-agent'];
    return this.authService.verifyPasswordResetOtp(dto, ipAddress, userAgent);
  }

  @Public()
  @Post('reset-password')
  @HttpCode(HttpStatus.OK)
  // Strict rate limit: 5 requests/min
  @Throttle({ default: { ttl: 60000, limit: 5 } })
  @ApiOperation({ summary: 'ওটিপি যাচাইয়ের পর নতুন পাসওয়ার্ড সেট করুন' })
  @ApiResponse({ status: 200, type: StandardSuccessResponseDto })
  @ApiResponse({ status: 400, type: StandardErrorResponseDto })
  @ApiResponse({ status: 401, type: StandardErrorResponseDto })
  async resetPassword(@Body() dto: ResetPasswordDto, @Req() req: Request) {
    const ipAddress = req.ip || req.socket?.remoteAddress;
    const userAgent = req.headers['user-agent'];
    return this.authService.resetPassword(dto, ipAddress, userAgent);
  }

  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth()
  @Post('reset-password-direct')
  @HttpCode(HttpStatus.OK)
  // Strict rate limit: 5 requests/min
  @Throttle({ default: { ttl: 60000, limit: 5 } })
  @ApiOperation({ summary: 'বর্তমান পাসওয়ার্ড জানা থাকলে সরাসরি পাসওয়ার্ড পরিবর্তন করুন (লগইন করা অবস্থায়)' })
  @ApiResponse({ status: 200, type: StandardSuccessResponseDto })
  @ApiResponse({ status: 400, type: StandardErrorResponseDto })
  @ApiResponse({ status: 401, type: StandardErrorResponseDto })
  async resetPasswordDirect(
    @CurrentUser() user: CurrentUserPayload,
    @Body() dto: ResetPasswordDirectDto,
    @Req() req: Request,
  ) {
    const ipAddress = req.ip || req.socket?.remoteAddress;
    const userAgent = req.headers['user-agent'];
    return this.authService.resetPasswordDirect(user.id, dto, ipAddress, userAgent);
  }
}

