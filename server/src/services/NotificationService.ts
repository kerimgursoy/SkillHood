import { Types } from 'mongoose';
import { Notification, User } from '../models';
import { FirebaseService } from './FirebaseService';

export class NotificationService {
  /**
   * Persists an in-app notification in MongoDB and sends best-effort FCM push.
   * Per Test Plan NOTI-003, FCM delivery errors must never fail the exchange operation.
   */
  static async notifyUser(params: {
    userId: string | Types.ObjectId;
    title: string;
    message: string;
    type: string;
    actionUrl?: string;
    payload?: Record<string, unknown>;
  }): Promise<void> {
    const { userId, title, message, type, actionUrl = '', payload = {} } = params;

    await Notification.create({
      user_id: userId,
      title,
      message,
      type,
      action_url: actionUrl,
      payload,
      is_read: false,
      created_at: new Date(),
    });

    try {
      const user = await User.findById(userId).select('fcm_tokens notification_preferences').lean();
      if (user && user.notification_preferences?.push_enabled && user.fcm_tokens.length > 0) {
        const stringData: Record<string, string> = { type, action_url: actionUrl };
        for (const [k, v] of Object.entries(payload)) {
          stringData[k] = String(v);
        }
        await FirebaseService.sendPushNotification(user.fcm_tokens, {
          title,
          body: message,
          data: stringData,
        });
      }
    } catch {
      // Intentionally swallowed so invalid/missing FCM tokens never break exchange flows
    }
  }
}
