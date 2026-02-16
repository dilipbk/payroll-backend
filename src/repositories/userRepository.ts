import BaseRepository from "./BaseRepository.ts";
import User from "../models/User.ts";
import type { IUser, UserDocument } from "../models/User.ts";

class UserRepository extends BaseRepository<IUser> {
  constructor() {
    super(User);
  }

  async findByUsername(username: string): Promise<UserDocument | null> {
    return User.findOne({ username }).select("+password +refreshToken") as Promise<UserDocument | null>;
  }

  async findByEmail(email: string): Promise<UserDocument | null> {
    return User.findOne({ email }) as Promise<UserDocument | null>;
  }

  async findByIdWithPassword(id: string): Promise<UserDocument | null> {
    return User.findById(id).select("+password") as Promise<UserDocument | null>;
  }

  async findByIdWithRefreshToken(id: string): Promise<UserDocument | null> {
    return User.findById(id).select("+refreshToken") as Promise<UserDocument | null>;
  }

  async atomicRefreshTokenRotation(
    userId: string,
    oldHash: string,
    newHash: string,
  ): Promise<UserDocument | null> {
    return User.findOneAndUpdate(
      { _id: userId, refreshToken: oldHash },
      { refreshToken: newHash },
      { new: true },
    ) as Promise<UserDocument | null>;
  }

  async updateRefreshToken(userId: string, token: string | null): Promise<UserDocument | null> {
    return User.findByIdAndUpdate(userId, { refreshToken: token }) as Promise<UserDocument | null>;
  }

  async assignRoles(userId: string, roleIds: string[]): Promise<UserDocument | null> {
    return User.findByIdAndUpdate(userId, { roles: roleIds }, { new: true }).populate("roles") as Promise<UserDocument | null>;
  }
}

export default new UserRepository();
