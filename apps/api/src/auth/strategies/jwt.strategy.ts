import { Injectable, UnauthorizedException } from '@nestjs/common';
import { PassportStrategy } from '@nestjs/passport';
import { ExtractJwt, Strategy } from 'passport-jwt';
import { ConfigService } from '@nestjs/config';
import { PrismaService } from '../../prisma/prisma.service';
import { ErrorCode } from '../../common/constants/error-codes';

@Injectable()
export class JwtStrategy extends PassportStrategy(Strategy) {
  constructor(
    private readonly configService: ConfigService,
    private readonly prisma: PrismaService,
  ) {
    super({
      jwtFromRequest: ExtractJwt.fromAuthHeaderAsBearerToken(),
      ignoreExpiration: false,
      secretOrKey: configService.getOrThrow<string>('jwt.accessSecret'),
    });
  }

  async validate(payload: { sub: string; sid?: string; kind?: string; tokenVersion: number }) {
    const session = payload.kind === 'access' && payload.sid
      ? await this.prisma.authSession.findFirst({
          where: {
            id: payload.sid,
            userId: payload.sub,
            expiresAt: { gt: new Date() },
            user: { isActive: true, deletedAt: null, tokenVersion: payload.tokenVersion },
          },
          select: { user: { select: { id: true, name: true, email: true, phone: true, role: true, isActive: true } } },
        })
      : null;
    if (!session) {
      throw new UnauthorizedException({
        errorCode: ErrorCode.AUTH_UNAUTHORIZED,
        message: 'আপনার সেশন মেয়াদোত্তীর্ণ হয়েছে। অনুগ্রহ করে পুনরায় লগইন করুন।',
      });
    }
    return session.user;
  }
}
