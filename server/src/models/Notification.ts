import mongoose, { Document, Schema, Types } from 'mongoose';

export interface INotification extends Document {
  user_id: Types.ObjectId;
  title: string;
  message: string;
  type: string;
  payload: Record<string, unknown>;
  is_read: boolean;
  action_url: string;
  created_at: Date;
}

const notificationSchema = new Schema<INotification>(
  {
    user_id: { type: Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    title: { type: String, required: true },
    message: { type: String, required: true },
    type: { type: String, required: true },
    payload: { type: Schema.Types.Mixed, default: {} },
    is_read: { type: Boolean, default: false, index: true },
    action_url: { type: String, default: '' },
    created_at: { type: Date, default: () => new Date(), index: true },
  },
  { timestamps: false }
);

export const Notification = mongoose.model<INotification>('Notification', notificationSchema, 'notifications');
