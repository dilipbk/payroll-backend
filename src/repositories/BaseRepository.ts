import type { Model, HydratedDocument, FilterQuery, SortOrder, PopulateOptions } from "mongoose";
import type { PaginatedResult } from "../types/index.ts";

interface FindAllOptions<T> {
  filter?: FilterQuery<T>;
  sort?: Record<string, SortOrder>;
  page?: number;
  limit?: number;
  populate?: PopulateOptions | PopulateOptions[] | string[];
}

interface FindOptions {
  populate?: PopulateOptions | PopulateOptions[] | string[];
}

class BaseRepository<T> {
  protected model: Model<T>;

  constructor(model: Model<T>) {
    this.model = model;
  }

  async findAll({ filter = {}, sort = { createdAt: -1 }, page = 1, limit = 20, populate = [] }: FindAllOptions<T> = {}): Promise<PaginatedResult<HydratedDocument<T>>> {
    const skip = (page - 1) * limit;
    const [data, total] = await Promise.all([
      this.model.find(filter).sort(sort).skip(skip).limit(limit).populate(populate),
      this.model.countDocuments(filter),
    ]);
    return {
      data: data as HydratedDocument<T>[],
      meta: {
        total,
        page,
        limit,
        totalPages: Math.ceil(total / limit),
      },
    };
  }

  async findById(id: string, { populate = [] }: FindOptions = {}): Promise<HydratedDocument<T> | null> {
    return this.model.findById(id).populate(populate) as Promise<HydratedDocument<T> | null>;
  }

  async findOne(filter: FilterQuery<T>, { populate = [] }: FindOptions = {}): Promise<HydratedDocument<T> | null> {
    return this.model.findOne(filter).populate(populate) as Promise<HydratedDocument<T> | null>;
  }

  async create(data: Partial<T>): Promise<HydratedDocument<T>> {
    const doc = new this.model(data);
    return doc.save() as Promise<HydratedDocument<T>>;
  }

  async updateById(id: string, data: Partial<T>): Promise<HydratedDocument<T> | null> {
    return this.model.findByIdAndUpdate(id, data, { new: true, runValidators: true }) as Promise<HydratedDocument<T> | null>;
  }

  async deleteById(id: string): Promise<HydratedDocument<T> | null> {
    return this.model.findByIdAndDelete(id) as Promise<HydratedDocument<T> | null>;
  }

  async softDeleteById(id: string): Promise<HydratedDocument<T> | null> {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any -- deletedAt may not exist on generic T
    return this.model.findByIdAndUpdate(id, { deletedAt: new Date() } as any, { new: true }) as Promise<HydratedDocument<T> | null>;
  }

  async restore(id: string): Promise<HydratedDocument<T> | null> {
    return this.model
      // eslint-disable-next-line @typescript-eslint/no-explicit-any -- deletedAt may not exist on generic T
      .findByIdAndUpdate(id, { deletedAt: null } as any, { new: true })
      .setOptions({ includeSoftDeleted: true }) as Promise<HydratedDocument<T> | null>;
  }
}

export default BaseRepository;
