import crypto from "node:crypto";
import jwt from "jsonwebtoken";
import type { JwtPayload } from "jsonwebtoken";
import bcrypt from "bcryptjs";
import env from "../config/env.ts";
import userRepository from "../repositories/userRepository.ts";
import { UnauthorizedError, ConflictError } from "../errors/index.ts";
import auditService from "./auditService.ts";
import type { RegisterBody } from "../validation/authValidation.ts";
import type { UserDocument } from "../models/User.ts";

interface AccessTokenPayload extends JwtPayload {
  userId: string;
  type: "access";
  jti: string;
}

interface RefreshTokenPayload extends JwtPayload {
  userId: string;
  type: "refresh";
}

interface TokenPair {
  accessToken: string;
  refreshToken: string;
}

interface AuthResult extends TokenPair {
  user: UserDocument;
}

async function hashRefreshToken(token: string): Promise<string> {
  return bcrypt.hash(token, 6);
}

const authService = {
  generateAccessToken(userId: string): string {
    return jwt.sign(
      { userId, type: "access", jti: crypto.randomUUID() },
      env.JWT_ACCESS_SECRET,
      { expiresIn: env.JWT_ACCESS_EXPIRES_IN as jwt.SignOptions["expiresIn"] },
    );
  },

  generateRefreshToken(userId: string): string {
    return jwt.sign(
      { userId, type: "refresh" },
      env.JWT_REFRESH_SECRET,
      { expiresIn: env.JWT_REFRESH_EXPIRES_IN as jwt.SignOptions["expiresIn"] },
    );
  },

  verifyAccessToken(token: string): AccessTokenPayload {
    const decoded = jwt.verify(token, env.JWT_ACCESS_SECRET) as AccessTokenPayload;
    if (decoded.type !== "access") {
      throw new UnauthorizedError("Invalid token type");
    }
    return decoded;
  },

  verifyRefreshToken(token: string): RefreshTokenPayload {
    const decoded = jwt.verify(token, env.JWT_REFRESH_SECRET) as RefreshTokenPayload;
    if (decoded.type !== "refresh") {
      throw new UnauthorizedError("Invalid token type");
    }
    return decoded;
  },

  async login(username: string, password: string, ip?: string): Promise<AuthResult> {
    const user = await userRepository.findByUsername(username);
    if (!user || !user.isActive) {
      throw new UnauthorizedError("Invalid credentials");
    }

    // Check account lockout
    if (user.lockedUntil && user.lockedUntil > new Date()) {
      const minutesLeft = Math.ceil((user.lockedUntil.getTime() - Date.now()) / 60000);
      throw new UnauthorizedError(
        `Account locked. Try again in ${minutesLeft} minute${minutesLeft === 1 ? "" : "s"}`,
      );
    }

    const isMatch = await user.comparePassword(password);
    if (!isMatch) {
      // Increment failed attempts
      user.failedLoginAttempts = (user.failedLoginAttempts || 0) + 1;
      if (user.failedLoginAttempts >= env.ACCOUNT_LOCKOUT_MAX_ATTEMPTS) {
        user.lockedUntil = new Date(Date.now() + env.ACCOUNT_LOCKOUT_DURATION_MINUTES * 60000);
      }
      await user.save();
      throw new UnauthorizedError("Invalid credentials");
    }

    // Reset lockout on successful login
    user.failedLoginAttempts = 0;
    user.lockedUntil = null;
    user.lastLoginDate = new Date();
    if (ip) {
      user.lastLoginIp = ip;
    }

    const accessToken = this.generateAccessToken(user._id.toString());
    const refreshToken = this.generateRefreshToken(user._id.toString());
    user.refreshToken = await hashRefreshToken(refreshToken);
    await user.save();

    auditService.log({
      actor: user._id.toString(),
      action: "login",
      resource: "auth",
      ip,
    });

    return { user, accessToken, refreshToken };
  },

  async register(userData: RegisterBody): Promise<AuthResult> {
    const existingByEmail = await userRepository.findByEmail(userData.email);
    if (existingByEmail) throw new ConflictError("Email already in use");

    const existingByUsername = await userRepository.findOne({ username: userData.username });
    if (existingByUsername) throw new ConflictError("Username already taken");

    const user = await userRepository.create({
      ...userData,
      emailVerifiedAt: new Date(),
    });

    const accessToken = this.generateAccessToken(user._id.toString());
    const refreshToken = this.generateRefreshToken(user._id.toString());
    await userRepository.updateRefreshToken(
      user._id.toString(),
      await hashRefreshToken(refreshToken),
    );

    return { user: user as UserDocument, accessToken, refreshToken };
  },

  async refreshTokens(oldRefreshToken: string): Promise<TokenPair> {
    const decoded = this.verifyRefreshToken(oldRefreshToken);

    const user = await userRepository.findByIdWithRefreshToken(decoded.userId);
    if (!user || !user.refreshToken) {
      throw new UnauthorizedError("Invalid refresh token");
    }

    const isValid = await bcrypt.compare(oldRefreshToken, user.refreshToken);
    if (!isValid) {
      throw new UnauthorizedError("Invalid refresh token");
    }

    const accessToken = this.generateAccessToken(user._id.toString());
    const newRefreshToken = this.generateRefreshToken(user._id.toString());
    const newHash = await hashRefreshToken(newRefreshToken);

    // Atomic rotation: only succeeds if refreshToken hasn't changed since we read it
    const updated = await userRepository.atomicRefreshTokenRotation(
      user._id.toString(),
      user.refreshToken,
      newHash,
    );

    if (!updated) {
      // Concurrent request already rotated — revoke all tokens for safety
      await userRepository.updateRefreshToken(user._id.toString(), null);
      throw new UnauthorizedError("Refresh token already used — all tokens revoked");
    }

    return { accessToken, refreshToken: newRefreshToken };
  },

  async logout(userId: string): Promise<void> {
    await userRepository.updateRefreshToken(userId, null);

    auditService.log({
      actor: userId,
      action: "logout",
      resource: "auth",
    });
  },
};

export default authService;
