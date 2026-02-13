import jwt from "jsonwebtoken";
import type { JwtPayload } from "jsonwebtoken";
import env from "../config/env.ts";
import userRepository from "../repositories/userRepository.ts";
import { UnauthorizedError, ConflictError } from "../errors/index.ts";
import type { RegisterBody } from "../validation/authValidation.ts";
import type { UserDocument } from "../models/User.ts";

interface AccessTokenPayload extends JwtPayload {
  userId: string;
}

interface TokenPair {
  accessToken: string;
  refreshToken: string;
}

interface AuthResult extends TokenPair {
  user: UserDocument;
}

const authService = {
  generateAccessToken(userId: string): string {
    return jwt.sign({ userId }, env.JWT_ACCESS_SECRET, {
      expiresIn: env.JWT_ACCESS_EXPIRES_IN as jwt.SignOptions["expiresIn"],
    });
  },

  generateRefreshToken(userId: string): string {
    return jwt.sign({ userId }, env.JWT_REFRESH_SECRET, {
      expiresIn: env.JWT_REFRESH_EXPIRES_IN as jwt.SignOptions["expiresIn"],
    });
  },

  verifyAccessToken(token: string): AccessTokenPayload {
    return jwt.verify(token, env.JWT_ACCESS_SECRET) as AccessTokenPayload;
  },

  verifyRefreshToken(token: string): AccessTokenPayload {
    return jwt.verify(token, env.JWT_REFRESH_SECRET) as AccessTokenPayload;
  },

  async login(username: string, password: string): Promise<AuthResult> {
    const user = await userRepository.findByUsername(username);
    if (!user || !user.isActive) {
      throw new UnauthorizedError("Invalid credentials");
    }

    const isMatch = await user.comparePassword(password);
    if (!isMatch) {
      throw new UnauthorizedError("Invalid credentials");
    }

    const accessToken = this.generateAccessToken(user._id.toString());
    const refreshToken = this.generateRefreshToken(user._id.toString());

    await userRepository.updateRefreshToken(user._id.toString(), refreshToken);

    user.lastLoginDate = new Date();
    await user.save();

    return { user, accessToken, refreshToken };
  },

  async register(userData: RegisterBody): Promise<AuthResult> {
    const existingByEmail = await userRepository.findByEmail(userData.email);
    if (existingByEmail) throw new ConflictError("Email already in use");

    const existingByUsername = await userRepository.findOne({ username: userData.username });
    if (existingByUsername) throw new ConflictError("Username already taken");

    const user = await userRepository.create(userData);

    const accessToken = this.generateAccessToken(user._id.toString());
    const refreshToken = this.generateRefreshToken(user._id.toString());
    await userRepository.updateRefreshToken(user._id.toString(), refreshToken);

    return { user: user as UserDocument, accessToken, refreshToken };
  },

  async refreshTokens(oldRefreshToken: string): Promise<TokenPair> {
    const decoded = this.verifyRefreshToken(oldRefreshToken);
    const user = await userRepository.findByRefreshToken(oldRefreshToken);

    if (!user || user._id.toString() !== decoded.userId) {
      throw new UnauthorizedError("Invalid refresh token");
    }

    const accessToken = this.generateAccessToken(user._id.toString());
    const refreshToken = this.generateRefreshToken(user._id.toString());
    await userRepository.updateRefreshToken(user._id.toString(), refreshToken);

    return { accessToken, refreshToken };
  },

  async logout(userId: string): Promise<void> {
    await userRepository.updateRefreshToken(userId, null);
  },
};

export default authService;
