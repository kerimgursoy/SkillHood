import mongoose, { Document, Schema } from 'mongoose';

export interface ISkillCategory extends Document {
  name: string;
  base_skill_value: number;
  description: string;
}

const skillCategorySchema = new Schema<ISkillCategory>({
  name: { type: String, required: true, unique: true, trim: true },
  base_skill_value: { type: Number, required: true, default: 1.0, min: 0.5 },
  description: { type: String, default: '' },
});

export const SkillCategory = mongoose.model<ISkillCategory>('SkillCategory', skillCategorySchema, 'skill_categories');
